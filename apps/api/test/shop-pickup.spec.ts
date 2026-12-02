import { randomUUID } from "node:crypto";
import { pickupSlots, store } from "@afternoon/catalog";
import { TOSS_CONFIG, type TossConfig } from "../src/payments/toss/toss.config";
import { CLOCK } from "../src/shop/clock";
import type { ShopView } from "../src/shop/shop.service";
import { openAdmin } from "./support/admin";
import { count, shopClient, startApp, type TestApp } from "./support/app";
import { startTossMock, type TossMock } from "./support/toss-mock";

// 픽업 시간 검사는 서버 시계에 기댄다. 시계를 주입해 경계를 고정한다(결정 022)
let now = new Date("2026-12-02T18:30:00+09:00");
let t: TestApp;
let toss: TossMock;
beforeAll(async () => {
  toss = await startTossMock();
  const config: TossConfig = {
    base: toss.url,
    clientKey: "test_gck_mock",
    secretKey: "test_gsk_mock",
    wait: { confirm: 500, lookup: 2_000 },
  };
  t = await startApp((builder) => {
    builder.overrideProvider(TOSS_CONFIG).useValue(config);
    builder.overrideProvider(CLOCK).useValue(() => now);
  });
});
afterAll(async () => {
  await t.close();
  await toss.close();
});
beforeEach(() => {
  now = new Date("2026-12-02T18:30:00+09:00");
});

const STORE = "uji-hours-tea-house";
const teaHouse = store(STORE);
if (!teaHouse) throw new Error("매장이 없다: " + STORE);

type Shop = ReturnType<typeof shopClient>;
type Item = { key: string; qty: number };

/** 말차 바움쿠헨 한 상자 19,000원. 배송이면 배송비 3,000원이 붙는 금액이다 */
const BAUM: Item[] = [{ key: "matcha-baum/box3", qty: 1 }];

function pickupOrder(
  items: Item[] = BAUM,
  at = "2026-12-02T19:30+09:00",
  extra: object = {},
) {
  return {
    id: randomUUID(),
    simulateFailure: false,
    items,
    pickup: { store: STORE, at },
    ...extra,
  };
}

async function stockOf(shop: Shop, key: string): Promise<number | undefined> {
  return ((await shop.get("view/stock")).body as ShopView).stock[key];
}
const ordersOf = (session: string) =>
  count(t.pool, "shop_orders WHERE session=$1 AND NOT sample", [session]);

describe("A12 픽업 시간 목록", () => {
  it("A12 18:30 주문은 오늘 19:30부터, 18:31 주문은 내일 11:30부터", () => {
    const at = (time: string) => pickupSlots(teaHouse, new Date(time));
    expect(at("2026-12-02T18:30:00+09:00")[0]).toBe("2026-12-02T19:30+09:00");
    // 주문 시각은 분 단위로 본다
    expect(at("2026-12-02T18:30:59+09:00")[0]).toBe("2026-12-02T19:30+09:00");
    expect(at("2026-12-02T18:31:00+09:00")[0]).toBe("2026-12-03T11:30+09:00");
    expect(at("2026-12-02T18:31:00+09:00").at(-1)).toBe(
      "2026-12-03T19:30+09:00",
    );
  });

  it("A12 한국 시간 자정 직후(UTC로는 전날)에도 오늘은 한국 날짜, 오늘·내일 30분 단위 17개씩", () => {
    const slots = pickupSlots(teaHouse, new Date("2026-12-02T00:10:00+09:00"));
    expect(slots).toHaveLength(34);
    expect(slots[0]).toBe("2026-12-02T11:30+09:00");
    expect(slots[1]).toBe("2026-12-02T12:00+09:00");
    expect(slots.at(-1)).toBe("2026-12-03T19:30+09:00");
  });

  it("A12 매장 페이지의 픽업 시간 문구가 검사 규칙과 같다", () => {
    expect(teaHouse.hours).toContainEqual(["픽업", "11:30~19:30 · 30분 단위"]);
  });
});

describe("A12 픽업 주문", () => {
  it("A12 서버가 배송비 0으로 다시 계산하고(35,000원 미만도) 재고를 빼고 결제완료·출고 1건, 배송지 없음", async () => {
    const shop = shopClient(t.app);
    // 화면이 보낸 배송비·금액·배송지는 무시한다
    const body = pickupOrder(BAUM, "2026-12-02T19:30+09:00", {
      fee: 3_000,
      total: 1,
      address: "서울시 어딘가 1",
    });
    const res = await shop.post("orders", body);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: body.id });

    const view = (await shop.get("view/orders")).body as ShopView;
    expect(view.stock["matcha-baum/box3"]).toBe(7);
    expect(view.orders).toHaveLength(1);
    const order = view.orders[0];
    expect(order).toMatchObject({
      id: body.id,
      stage: "결제완료",
      dispatch: 1,
    });
    expect(order?.receipt).toMatchObject({
      subtotal: 19_000,
      fee: 0,
      total: 19_000,
      pickup: { store: STORE, at: "2026-12-02T19:30+09:00" },
    });
    expect(order?.receipt).not.toHaveProperty("address");
    expect(order?.receipt).not.toHaveProperty("note");
    const paid = await t.pool.query<{ paid: boolean; amount: number }>(
      "SELECT paid, amount FROM payments WHERE id=$1",
      [body.id],
    );
    expect(paid.rows).toEqual([{ paid: true, amount: 19_000 }]);
  });

  it("A12 같은 상품을 배송으로 주문하면 배송비가 그대로 붙는다", async () => {
    const shop = shopClient(t.app);
    const res = await shop.post("orders", {
      id: randomUUID(),
      address: "샘플 집 · 오후길 1, 101호",
      note: "문 앞에 놓아 주세요",
      simulateFailure: false,
      items: BAUM,
    });
    expect(res.status).toBe(201);
    const { orders } = (await shop.get("view/orders")).body as ShopView;
    expect(orders[0]?.receipt).toMatchObject({ fee: 3_000, total: 22_000 });
    expect(orders[0]?.receipt).not.toHaveProperty("pickup");
  });

  it("A12 매장에서 받을 수 없는 상품이 섞이면 400과 그 상품 이름, 주문·재고 변화 없음", async () => {
    const shop = shopClient(t.app);
    const res = await shop.post(
      "orders",
      pickupOrder([...BAUM, { key: "jam/small", qty: 1 }]),
    );
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      statusCode: 400,
      code: "PICKUP_UNAVAILABLE",
      message: "매장에서 받을 수 없는 상품이 있습니다: 딸기 프리저브 120g",
    });
    expect(await ordersOf(shop.session)).toBe(0);
    expect(await stockOf(shop, "matcha-baum/box3")).toBeUndefined();
  });

  it("A12 18:30 주문은 오늘 19:30을 고를 수 있다", async () => {
    const shop = shopClient(t.app);
    const res = await shop.post("orders", pickupOrder());
    expect(res.status).toBe(201);
  });

  it("A12 18:31 주문은 오늘 19:30이 400, 내일 11:30은 된다", async () => {
    now = new Date("2026-12-02T18:31:00+09:00");
    const shop = shopClient(t.app);
    const late = await shop.post("orders", pickupOrder());
    expect(late.status).toBe(400);
    expect(late.body).toMatchObject({ code: "PICKUP_TIME" });
    const tomorrow = await shop.post(
      "orders",
      pickupOrder(BAUM, "2026-12-03T11:30+09:00"),
    );
    expect(tomorrow.status).toBe(201);
  });

  it.each<[string, unknown]>([
    ["30분 단위가 아님", "2026-12-03T12:15+09:00"],
    ["11:30보다 이름", "2026-12-03T11:00+09:00"],
    ["19:30보다 늦음", "2026-12-03T20:00+09:00"],
    ["오늘·내일이 아님(모레)", "2026-12-04T12:00+09:00"],
    ["지난 날", "2026-12-01T12:00+09:00"],
    ["한국 시간 표기가 아님", "2026-12-03T03:00Z"],
    ["날짜 형식이 아님", "내일 12시"],
    ["문자열이 아님", 1_767_000_000_000],
    ["시간 없음", undefined],
  ])("A12 픽업 시간 %s → 400, 주문·재고 변화 없음", async (_, at) => {
    const shop = shopClient(t.app);
    const res = await shop.post("orders", {
      ...pickupOrder(),
      pickup: { store: STORE, at },
    });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "PICKUP_TIME" });
    expect(await ordersOf(shop.session)).toBe(0);
    expect(await stockOf(shop, "matcha-baum/box3")).toBeUndefined();
  });

  it.each<[string, unknown]>([
    ["없는 매장", { store: "nope", at: "2026-12-03T12:00+09:00" }],
    ["객체가 아님", "uji-hours-tea-house"],
  ])("A12 픽업 정보 %s → 400", async (_, pickup) => {
    const shop = shopClient(t.app);
    const res = await shop.post("orders", { ...pickupOrder(), pickup });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      message: "픽업할 매장을 확인해 주세요.",
    });
    expect(await ordersOf(shop.session)).toBe(0);
  });
});

describe("A12 픽업 주문의 재전송·동시 주문(A5·A7과 같다)", () => {
  it("A12 같은 주문번호·같은 내용이면 같은 id, 재고 차감 한 번. 픽업 시간이 다르면 409", async () => {
    const shop = shopClient(t.app);
    const body = pickupOrder();
    const first = await shop.post("orders", body);
    const again = await shop.post("orders", body);
    expect([first.status, again.status]).toEqual([201, 201]);
    expect(again.body).toEqual({ id: body.id });
    expect(await stockOf(shop, "matcha-baum/box3")).toBe(7);

    const moved = await shop.post("orders", {
      ...body,
      pickup: { store: STORE, at: "2026-12-03T11:30+09:00" },
    });
    expect(moved.status).toBe(409);
    // 같은 주문번호로 배송 주문을 보내도 409
    const shipped = await shop.post("orders", {
      id: body.id,
      address: "샘플 집 · 오후길 1, 101호",
      note: "문 앞에 놓아 주세요",
      simulateFailure: false,
      items: BAUM,
    });
    expect(shipped.status).toBe(409);
    expect(await ordersOf(shop.session)).toBe(1);
    expect(await stockOf(shop, "matcha-baum/box3")).toBe(7);
  });

  it("A12 마지막 재고 1개에 픽업·배송 동시 주문이면 1건 성공, 1건 409 INSUFFICIENT_STOCK", async () => {
    const shop = shopClient(t.app);
    const financier = [{ key: "matcha-financier/box4", qty: 1 }];
    expect((await shop.post("orders", pickupOrder(financier))).status).toBe(
      201,
    );
    const results = await Promise.all([
      shop.post("orders", pickupOrder(financier)),
      shop.post("orders", {
        id: randomUUID(),
        address: "샘플 집 · 오후길 1, 101호",
        note: "문 앞에 놓아 주세요",
        simulateFailure: false,
        items: financier,
      }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await stockOf(shop, "matcha-financier/box4")).toBe(0);
  });

  it("A12 결제완료 픽업 주문은 고객이 취소할 수 있고 재고가 돌아온다(A9와 같다)", async () => {
    const shop = shopClient(t.app);
    const body = pickupOrder();
    await shop.post("orders", body);
    expect((await shop.post(`orders/${body.id}/cancel`)).status).toBe(201);
    expect(await stockOf(shop, "matcha-baum/box3")).toBe(8);
  });
});

describe("A12 픽업 주문의 토스 결제(A10·B1과 같은 금액 계산)", () => {
  it("A12 토스 주문 금액도 배송비 0. 배송비를 더한 금액을 보내면 409", async () => {
    const shop = shopClient(t.app);
    const withFee = await shop.post(
      "orders",
      pickupOrder(BAUM, undefined, { method: "toss", amount: 22_000 }),
    );
    expect(withFee.status).toBe(409);
    const res = await shop.post(
      "orders",
      pickupOrder(BAUM, undefined, { method: "toss", amount: 19_000 }),
    );
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ amount: 19_000 });
  });

  it("A12 토스 주문도 픽업 시간을 검사한다(결제창을 열기 전 400)", async () => {
    const shop = shopClient(t.app);
    const res = await shop.post(
      "orders",
      pickupOrder(BAUM, "2026-12-02T19:00+09:00", {
        method: "toss",
        amount: 19_000,
      }),
    );
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: "PICKUP_TIME" });
    expect(
      await count(t.pool, "shop_toss WHERE session=$1", [shop.session]),
    ).toBe(0);
  });

  it("A12 토스 승인 뒤 주문에 픽업 정보가 남고 출고 1건", async () => {
    const shop = shopClient(t.app);
    const created = await shop.post(
      "orders",
      pickupOrder(BAUM, undefined, { method: "toss", amount: 19_000 }),
    );
    const { id } = created.body as { id: string };
    const paymentKey = "done-" + randomUUID();
    const res = await shop.post("toss/confirm", {
      orderId: id,
      paymentKey,
      amount: 19_000,
    });
    expect(res.status).toBe(201);
    const { orders, stock } = (await shop.get("view/orders")).body as ShopView;
    expect(stock["matcha-baum/box3"]).toBe(7);
    expect(orders[0]).toMatchObject({ id, stage: "결제완료", dispatch: 1 });
    expect(orders[0]?.receipt).toMatchObject({
      method: "toss",
      fee: 0,
      total: 19_000,
      pickup: { store: STORE, at: "2026-12-02T19:30+09:00" },
    });
  });
});

describe("A3 픽업 주문의 체험 공간 격리", () => {
  it("A3 세션 A의 픽업 주문이 세션 B의 주문 내역과 CS 픽업 준비 건수에 보이지 않는다", async () => {
    const a = shopClient(t.app);
    const b = shopClient(t.app);
    expect((await a.post("orders", pickupOrder())).status).toBe(201);
    const viewB = (await b.get("view/orders")).body as ShopView;
    expect(viewB.orders).toEqual([]);
    expect(viewB.stock).toEqual({});

    const csA = await openAdmin(t.app, "CS", { session: a.session });
    const csB = await openAdmin(t.app, "CS", { session: b.session });
    expect((await csA.get("tasks").expect(200)).body).toMatchObject({
      pickup: 1,
    });
    expect((await csB.get("tasks").expect(200)).body).toMatchObject({
      pickup: 0,
    });
  });
});
