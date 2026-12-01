import { randomUUID } from "node:crypto";
import { addresses, deliveryNotes, products } from "@afternoon/catalog";
import type { ShopView } from "../src/shop/shop.service";
import { adminCall, openAdmin } from "./support/admin";
import { randomIp, shopClient, startApp, type TestApp } from "./support/app";

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(async () => {
  await t.close();
});

interface InventoryRow {
  key: string;
  product: string;
  productId: string;
  brand: string;
  option: string;
  stock: number;
  price: number;
  sale: string;
}

const KEY = "jam/small";
const JAM = products.find((p) => p.id === "jam");
const SMALL = JAM?.variants.find((v) => v.id === "small");
const INITIAL = SMALL?.stock ?? -1;

async function inventoryOf(md: Awaited<ReturnType<typeof openAdmin>>) {
  return (await md.get("inventory").expect(200)).body as InventoryRow[];
}

function orderBody(key: string) {
  return {
    id: randomUUID(),
    address: addresses[0],
    note: deliveryNotes[0],
    simulateFailure: false,
    items: [{ key, qty: 1 }],
  };
}

describe("D1 MD 재고 저장", () => {
  it("C1·C5 비로그인은 401, CS는 403(읽기·저장 모두)", async () => {
    const session = randomUUID();
    const ip = randomIp();
    await adminCall(t.app, "get", "inventory", { session, ip }).expect(401);
    await adminCall(t.app, "post", "inventory", {
      session,
      ip,
      body: { key: KEY, before: INITIAL, qty: 1 },
    }).expect(401);
    const cs = await openAdmin(t.app, "CS");
    await cs.get("inventory").expect(403);
    await cs
      .post("inventory", { key: KEY, before: INITIAL, qty: 1 })
      .expect(403);
  });

  it("D1 모든 옵션이 상품·브랜드·가격·재고·판매 상태와 함께 나온다", async () => {
    const md = await openAdmin(t.app, "MD");
    const rows = await inventoryOf(md);
    const total = products.reduce((n, p) => n + p.variants.length, 0);
    expect(rows).toHaveLength(total);
    expect(rows.find((r) => r.key === KEY)).toEqual({
      key: KEY,
      product: JAM?.name,
      productId: "jam",
      brand: JAM?.brand,
      option: SMALL?.label,
      stock: INITIAL,
      price: SMALL?.price,
      sale: "판매중",
    });
  });

  it("D1 읽었던 값(before)이 맞으면 반영되고 상점 view/stock에 보인다", async () => {
    const md = await openAdmin(t.app, "MD");
    const res = await md.post("inventory", {
      key: KEY,
      before: INITIAL,
      qty: 3,
    });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ stock: 3 });
    const shop = shopClient(t.app, md.session);
    expect(((await shop.get("view/stock")).body as ShopView).stock[KEY]).toBe(
      3,
    );
    expect((await inventoryOf(md)).find((r) => r.key === KEY)?.stock).toBe(3);
    // 이어서 바꾸려면 방금 저장한 값이 before다
    await md.post("inventory", { key: KEY, before: 3, qty: 0 }).expect(201);
    expect(((await shop.get("view/stock")).body as ShopView).stock[KEY]).toBe(
      0,
    );
  });

  it("D1 before가 다르면 409이고 값은 그대로", async () => {
    const md = await openAdmin(t.app, "MD");
    await md
      .post("inventory", { key: KEY, before: INITIAL, qty: 5 })
      .expect(201);
    const res = await md.post("inventory", {
      key: KEY,
      before: INITIAL,
      qty: 1,
    });
    expect(res.status).toBe(409);
    expect((await inventoryOf(md)).find((r) => r.key === KEY)?.stock).toBe(5);
  });

  it("D1 같은 before로 동시에 저장하면 하나만 반영된다", async () => {
    const md = await openAdmin(t.app, "MD");
    const results = await Promise.all(
      [1, 2].map((qty) =>
        md.post("inventory", { key: KEY, before: INITIAL, qty }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it("D1 재고 0이면 상점 주문이 409 INSUFFICIENT_STOCK", async () => {
    const md = await openAdmin(t.app, "MD");
    await md
      .post("inventory", { key: KEY, before: INITIAL, qty: 0 })
      .expect(201);
    const res = await shopClient(t.app, md.session).post(
      "orders",
      orderBody(KEY),
    );
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "INSUFFICIENT_STOCK" });
  });

  it.each([
    ["없는 옵션", { key: "nope/x", before: 1, qty: 1 }],
    ["음수", { key: KEY, before: INITIAL, qty: -1 }],
    ["1000", { key: KEY, before: INITIAL, qty: 1000 }],
    ["소수", { key: KEY, before: INITIAL, qty: 1.5 }],
    ["문자", { key: KEY, before: INITIAL, qty: "3" }],
    ["before 없음", { key: KEY, qty: 3 }],
    ["before 소수", { key: KEY, before: 1.5, qty: 3 }],
    ["빈 본문", {}],
  ])("D1 잘못된 저장 요청(%s)은 400", async (_name, body) => {
    const md = await openAdmin(t.app, "MD");
    await md.post("inventory", body).expect(400);
    expect((await inventoryOf(md)).find((r) => r.key === KEY)?.stock).toBe(
      INITIAL,
    );
  });

  it("D1 0과 999는 저장된다", async () => {
    const md = await openAdmin(t.app, "MD");
    await md
      .post("inventory", { key: KEY, before: INITIAL, qty: 999 })
      .expect(201);
    await md.post("inventory", { key: KEY, before: 999, qty: 0 }).expect(201);
  });

  it("D1 다른 체험 공간의 재고는 바뀌지 않는다", async () => {
    const md = await openAdmin(t.app, "MD");
    const other = await openAdmin(t.app, "MD");
    await md
      .post("inventory", { key: KEY, before: INITIAL, qty: 1 })
      .expect(201);
    expect((await inventoryOf(other)).find((r) => r.key === KEY)?.stock).toBe(
      INITIAL,
    );
  });
});

describe("D2 MD 판매 상태", () => {
  it("C1·C5 비로그인은 401, CS는 403", async () => {
    const body = { product: "jam", status: "판매중지", before: "판매중" };
    await adminCall(t.app, "post", "sale", {
      session: randomUUID(),
      ip: randomIp(),
      body,
    }).expect(401);
    const cs = await openAdmin(t.app, "CS");
    await cs.post("sale", body).expect(403);
  });

  it("D2 판매중지면 상점 주문은 409, 재고는 그대로", async () => {
    const md = await openAdmin(t.app, "MD");
    const shop = shopClient(t.app, md.session);
    const res = await md.post("sale", {
      product: "jam",
      status: "판매중지",
      before: "판매중",
    });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ sale: "판매중지" });
    expect(((await shop.get("view/stock")).body as ShopView).sales["jam"]).toBe(
      "판매중지",
    );
    const order = await shop.post("orders", orderBody(KEY));
    expect(order.status).toBe(409);
    expect(order.body).toMatchObject({ message: "판매가 중지된 상품입니다." });
    expect((await inventoryOf(md)).find((r) => r.key === KEY)?.stock).toBe(
      INITIAL,
    );
    expect((await inventoryOf(md)).find((r) => r.key === KEY)?.sale).toBe(
      "판매중지",
    );
  });

  it("D2 숨김도 주문을 막고, 판매중으로 되돌리면 다시 주문된다", async () => {
    const md = await openAdmin(t.app, "MD");
    const shop = shopClient(t.app, md.session);
    await md
      .post("sale", { product: "jam", status: "숨김", before: "판매중" })
      .expect(201);
    await shop.post("orders", orderBody(KEY)).expect(409);
    await md
      .post("sale", { product: "jam", status: "판매중", before: "숨김" })
      .expect(201);
    await shop.post("orders", orderBody(KEY)).expect(201);
  });

  it("D2 before가 다르면 409", async () => {
    const md = await openAdmin(t.app, "MD");
    await md
      .post("sale", { product: "jam", status: "판매중지", before: "판매중" })
      .expect(201);
    await md
      .post("sale", { product: "jam", status: "숨김", before: "판매중" })
      .expect(409);
    expect((await inventoryOf(md)).find((r) => r.key === KEY)?.sale).toBe(
      "판매중지",
    );
  });

  it.each([
    ["없는 상품", { product: "nope", status: "판매중지", before: "판매중" }],
    ["없는 상태", { product: "jam", status: "품절", before: "판매중" }],
    ["없는 before", { product: "jam", status: "판매중지", before: "품절" }],
    ["before 없음", { product: "jam", status: "판매중지" }],
    ["빈 본문", {}],
  ])("D2 잘못된 요청(%s)은 400", async (_name, body) => {
    const md = await openAdmin(t.app, "MD");
    await md.post("sale", body).expect(400);
  });

  it("D2 다른 체험 공간의 판매 상태는 바뀌지 않는다", async () => {
    const md = await openAdmin(t.app, "MD");
    const other = await openAdmin(t.app, "MD");
    await md
      .post("sale", { product: "jam", status: "판매중지", before: "판매중" })
      .expect(201);
    expect((await inventoryOf(other)).find((r) => r.key === KEY)?.sale).toBe(
      "판매중",
    );
  });
});
