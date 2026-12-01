import { randomUUID } from "node:crypto";
import { addresses, deliveryNotes } from "@afternoon/catalog";
import type { ShopView } from "../src/shop/shop.service";
import { count, shopClient, startApp, type TestApp } from "./support/app";

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(async () => {
  await t.close();
});

type Shop = ReturnType<typeof shopClient>;
type Item = { key: string; qty: number };

function order(items: Item[], extra: object = {}) {
  return {
    id: randomUUID(),
    address: addresses[0],
    note: deliveryNotes[0],
    simulateFailure: false,
    items,
    ...extra,
  };
}

async function stockOf(shop: Shop, key: string): Promise<number | undefined> {
  return ((await shop.get("view/stock")).body as ShopView).stock[key];
}

const ordersOf = (session: string) =>
  count(t.pool, "shop_orders WHERE session=$1 AND NOT sample", [session]);
const dispatchOf = (id: string) =>
  count(t.pool, "dispatches WHERE order_id=$1", [id]);

describe("A4 가상 주문", () => {
  it("A4 서버가 catalog로 금액을 다시 계산하고 재고를 빼고 결제완료·출고 1건", async () => {
    const shop = shopClient(t.app);
    // 화면이 보낸 가격·금액은 무시한다
    const body = order([{ key: "jam/small", qty: 2, price: 1 } as Item], {
      amount: 1,
      total: 1,
    });
    const res = await shop.post("orders", body);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: body.id });

    const view = (await shop.get("view/orders")).body as ShopView;
    expect(view.stock["jam/small"]).toBe(6);
    expect(view.orders).toHaveLength(1);
    expect(view.orders[0]).toMatchObject({
      id: body.id,
      stage: "결제완료",
      dispatch: 1,
      receipt: {
        subtotal: 17_000,
        fee: 3_000,
        total: 20_000,
        giftBag: false,
        items: [
          {
            key: "jam/small",
            name: "딸기 프리저브 120g",
            label: "한 병",
            price: 8_500,
            qty: 2,
          },
        ],
      },
    });
    const paid = await t.pool.query<{ paid: boolean; amount: number }>(
      "SELECT paid, amount FROM payments WHERE id=$1",
      [body.id],
    );
    expect(paid.rows).toEqual([{ paid: true, amount: 20_000 }]);
  });

  it("A4 35,000원 이상이면 배송비 0원, 선물 상품이 있을 때만 쇼핑백", async () => {
    const shop = shopClient(t.app);
    const gift = order([{ key: "tea-gift/tin3", qty: 2 }], { giftBag: true });
    expect((await shop.post("orders", gift)).status).toBe(201);
    const plain = order([{ key: "jam/small", qty: 1 }], { giftBag: true });
    expect((await shop.post("orders", plain)).status).toBe(201);

    const { orders } = (await shop.get("view/orders")).body as ShopView;
    const receipt = (id: string) =>
      orders.find((o) => o.id === id)?.receipt as Record<string, unknown>;
    expect(receipt(gift.id)).toMatchObject({
      subtotal: 56_000,
      fee: 0,
      total: 56_000,
      giftBag: true,
    });
    expect(receipt(plain.id)).toMatchObject({ total: 11_500, giftBag: false });
  });

  it("A4 반영 실패를 재현하면 승인 확인 중, 재고는 빠지고 출고 0", async () => {
    const shop = shopClient(t.app);
    const body = order([{ key: "jam/small", qty: 1 }], {
      simulateFailure: true,
    });
    expect((await shop.post("orders", body)).status).toBe(201);
    const { orders, stock } = (await shop.get("view/orders")).body as ShopView;
    expect(orders[0]).toMatchObject({ stage: "승인 확인 중", dispatch: 0 });
    expect(stock["jam/small"]).toBe(7);
  });
});

describe("A5 같은 주문번호 재전송", () => {
  it("A5 같은 내용이면 같은 id, 주문·재고 차감은 한 번", async () => {
    const shop = shopClient(t.app);
    const body = order([{ key: "jam/small", qty: 1 }], { giftBag: false });
    const first = await shop.post("orders", body);
    const again = await shop.post("orders", body);
    expect([first.status, again.status]).toEqual([201, 201]);
    expect(again.body).toEqual({ id: body.id });
    expect(await ordersOf(shop.session)).toBe(1);
    expect(await stockOf(shop, "jam/small")).toBe(7);
  });

  it("A5 같은 주문번호에 다른 내용이면 409, 기존 주문 그대로", async () => {
    const shop = shopClient(t.app);
    const body = order([{ key: "jam/small", qty: 1 }]);
    expect((await shop.post("orders", body)).status).toBe(201);
    const changed = await shop.post("orders", {
      ...body,
      items: [{ key: "jam/small", qty: 2 }],
    });
    expect(changed.status).toBe(409);
    expect(changed.body).toMatchObject({
      message: "주문 정보가 변경됐습니다.",
    });
    expect(await ordersOf(shop.session)).toBe(1);
    expect(await stockOf(shop, "jam/small")).toBe(7);
  });

  it("A5 다른 세션이 같은 주문번호를 쓰면 409", async () => {
    const a = shopClient(t.app);
    const b = shopClient(t.app);
    const body = order([{ key: "jam/small", qty: 1 }]);
    expect((await a.post("orders", body)).status).toBe(201);
    expect((await b.post("orders", body)).status).toBe(409);
    expect(await ordersOf(b.session)).toBe(0);
  });
});

describe("A6 재고 부족·판매중지", () => {
  it("A6 재고보다 많이 주문하면 409 INSUFFICIENT_STOCK, 재고 변화 없음", async () => {
    const shop = shopClient(t.app);
    const res = await shop.post(
      "orders",
      order([
        { key: "butter-cookie/tin", qty: 1 },
        { key: "jam/small", qty: 9 },
      ]),
    );
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      statusCode: 409,
      code: "INSUFFICIENT_STOCK",
      message:
        "딸기 프리저브 120g 한 병 재고가 부족합니다. 장바구니에서 수량을 확인해 주세요.",
    });
    // 앞 품목(쿠키)의 차감도 함께 되돌린다
    const { stock } = (await shop.get("view/stock")).body as ShopView;
    expect(stock).toEqual({});
    expect(await ordersOf(shop.session)).toBe(0);
  });

  it("A6 초기 재고 0인 옵션은 409 INSUFFICIENT_STOCK", async () => {
    const shop = shopClient(t.app);
    const res = await shop.post(
      "orders",
      order([{ key: "tea/twenty", qty: 1 }]),
    );
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "INSUFFICIENT_STOCK" });
  });

  it("A6 판매중지 상품은 409 판매중지 안내, 재고 변화 없음", async () => {
    const shop = shopClient(t.app);
    await shop.get("view/stock");
    await t.pool.query("INSERT INTO shop_sale VALUES($1,'jam','판매중지')", [
      shop.session,
    ]);
    const res = await shop.post(
      "orders",
      order([{ key: "jam/small", qty: 1 }]),
    );
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ message: "판매가 중지된 상품입니다." });
    expect(await stockOf(shop, "jam/small")).toBeUndefined();
    expect(await ordersOf(shop.session)).toBe(0);
  });
});

describe("A7 마지막 재고", () => {
  it("A7 마지막 재고 1개에 동시 주문 2건이면 1건 성공, 1건 409, 재고 0", async () => {
    const shop = shopClient(t.app);
    // 말차 휘낭시에는 초기 재고 2개. 하나를 먼저 사서 1개를 남긴다
    const first = order([{ key: "matcha-financier/box4", qty: 1 }]);
    expect((await shop.post("orders", first)).status).toBe(201);
    expect(await stockOf(shop, "matcha-financier/box4")).toBe(1);

    const results = await Promise.all([
      shop.post("orders", order([{ key: "matcha-financier/box4", qty: 1 }])),
      shop.post("orders", order([{ key: "matcha-financier/box4", qty: 1 }])),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await stockOf(shop, "matcha-financier/box4")).toBe(0);
    expect(await ordersOf(shop.session)).toBe(2);
  });
});

describe("A8 잘못된 주문", () => {
  const valid = () => order([{ key: "jam/small", qty: 1 }]);
  it.each<[string, object]>([
    ["상품 없음", { items: [] }],
    ["items가 배열 아님", { items: "jam/small" }],
    ["없는 상품", { items: [{ key: "nope/small", qty: 1 }] }],
    ["없는 옵션", { items: [{ key: "jam/large", qty: 1 }] }],
    ["수량 0", { items: [{ key: "jam/small", qty: 0 }] }],
    ["수량 1000", { items: [{ key: "jam/small", qty: 1000 }] }],
    ["수량 소수", { items: [{ key: "jam/small", qty: 1.5 }] }],
    ["수량 문자열", { items: [{ key: "jam/small", qty: "1" }] }],
    [
      "중복 SKU",
      {
        items: [
          { key: "jam/small", qty: 1 },
          { key: "jam/small", qty: 1 },
        ],
      },
    ],
    ["목록에 없는 배송지", { address: "서울시 어딘가 1" }],
    ["목록에 없는 배송 메모", { note: "아무 데나" }],
    ["재현 여부 없음", { simulateFailure: undefined }],
    ["주문번호가 UUID 아님", { id: "order-1" }],
  ])("A8 %s → 400, 주문·재고 변화 없음", async (_, change) => {
    const shop = shopClient(t.app);
    const res = await shop.post("orders", { ...valid(), ...change });
    expect(res.status).toBe(400);
    expect(await ordersOf(shop.session)).toBe(0);
    expect(await stockOf(shop, "jam/small")).toBeUndefined();
  });
});

describe("A9 고객 취소", () => {
  it("A9 결제완료 주문을 취소하면 재고가 돌아오고 출고가 빠진다. 두 번 취소해도 복구 1회", async () => {
    const shop = shopClient(t.app);
    const body = order([{ key: "jam/small", qty: 2 }]);
    await shop.post("orders", body);
    expect(await stockOf(shop, "jam/small")).toBe(6);

    const first = await shop.post(`orders/${body.id}/cancel`);
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ id: body.id, paid: false, dispatch: 0 });
    const again = await shop.post(`orders/${body.id}/cancel`);
    expect(again.status).toBe(201);
    expect(await stockOf(shop, "jam/small")).toBe(8);

    const { orders } = (await shop.get("view/orders")).body as ShopView;
    expect(orders[0]).toMatchObject({ stage: "취소완료", dispatch: 0 });
    const refund = await t.pool.query<{ refund: unknown }>(
      "SELECT refund FROM shop_orders WHERE id=$1",
      [body.id],
    );
    expect(refund.rows[0]?.refund).toMatchObject({ amount: 20_000 });
  });

  it("A9 동시에 두 번 취소해도 재고 복구 1회", async () => {
    const shop = shopClient(t.app);
    const body = order([{ key: "jam/small", qty: 3 }]);
    await shop.post("orders", body);
    const results = await Promise.all([
      shop.post(`orders/${body.id}/cancel`),
      shop.post(`orders/${body.id}/cancel`),
    ]);
    expect(results.map((r) => r.status)).toEqual([201, 201]);
    expect(await stockOf(shop, "jam/small")).toBe(8);
  });

  it("A9 결제완료가 아닌 주문(승인 확인 중)은 409", async () => {
    const shop = shopClient(t.app);
    const body = order([{ key: "jam/small", qty: 1 }], {
      simulateFailure: true,
    });
    await shop.post("orders", body);
    const res = await shop.post(`orders/${body.id}/cancel`);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      message: "결제완료 주문만 취소할 수 있습니다.",
    });
    expect(await stockOf(shop, "jam/small")).toBe(7);
  });

  it("A9 샘플 주문·다른 세션 주문·없는 주문은 404, 주문번호가 UUID 아니면 400", async () => {
    const a = shopClient(t.app);
    const b = shopClient(t.app);
    const body = order([{ key: "jam/small", qty: 1 }]);
    await a.post("orders", body);
    const sample = await t.pool.query<{ id: string }>(
      "SELECT id FROM shop_orders WHERE session=$1 AND sample AND stage='결제완료' LIMIT 1",
      [a.session],
    );
    expect((await a.post(`orders/${sample.rows[0]?.id}/cancel`)).status).toBe(
      404,
    );
    expect((await b.post(`orders/${body.id}/cancel`)).status).toBe(404);
    expect((await a.post(`orders/${randomUUID()}/cancel`)).status).toBe(404);
    expect((await a.post("orders/nope/cancel")).status).toBe(400);
    expect(await dispatchOf(body.id)).toBe(1);
  });
});
