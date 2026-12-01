import { randomUUID } from "node:crypto";
import request from "supertest";
import type { Merch } from "@afternoon/catalog";
import type { MerchEdit, ShopView } from "../src/shop/shop.service";
import { count, shopClient, startApp, type TestApp } from "./support/app";

type MerchBody = Merch & { edits: MerchEdit[] };

let t: TestApp;
beforeAll(async () => {
  t = await startApp();
});
afterAll(async () => {
  await t.close();
});

const samples = (session: string) =>
  count(t.pool, "shop_orders WHERE session=$1 AND sample", [session]);

describe("A1 세션 헤더 검사", () => {
  it.each([
    ["view/stock", undefined],
    ["view/stock", "abc"],
    ["view/orders", "123e4567-e89b-12d3-a456-42661417400"],
    ["merch", undefined],
    ["merch", "not-a-uuid"],
  ])("A1 GET %s, 세션 %p → 400", async (path, session) => {
    const req = request(t.app.getHttpServer()).get("/api/shop/" + path);
    const res = await (session ? req.set("x-shop-session", session) : req);
    expect(res.status).toBe(400);
    // 화면은 message를 읽는다. Nest 기본 예외 모양을 고정한다
    expect(res.body).toEqual({
      statusCode: 400,
      message: "체험 세션을 확인해 주세요.",
      error: "Bad Request",
    });
  });
});

describe("A2 처음 연 세션의 샘플 주문", () => {
  it("A2 view/stock을 처음 열면 샘플 주문 7건이 생긴다", async () => {
    const shop = shopClient(t.app);
    const res = await shop.get("view/stock");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ stock: {}, sales: {}, orders: [] });
    expect(await samples(shop.session)).toBe(7);

    const stages = await t.pool.query<{ stage: string; n: number }>(
      "SELECT stage, count(*)::int n FROM shop_orders WHERE session=$1 GROUP BY stage ORDER BY stage",
      [shop.session],
    );
    expect(Object.fromEntries(stages.rows.map((r) => [r.stage, r.n]))).toEqual({
      결제완료: 2,
      배송준비중: 1,
      배송중: 1,
      배송완료: 1,
      취소완료: 1,
      "승인 확인 중": 1,
    });
    // 승인 확인 중인 샘플은 승인은 있지만 반영·출고가 없다(관리자 복구 체험용)
    const pending = await t.pool.query<{ applied: number; dispatch: number }>(
      `SELECT (SELECT count(*)::int FROM payment_events e WHERE e.order_id=o.id) applied,
              (SELECT count(*)::int FROM dispatches d WHERE d.order_id=o.id) dispatch
       FROM shop_orders o WHERE session=$1 AND stage='승인 확인 중'`,
      [shop.session],
    );
    expect(pending.rows).toEqual([{ applied: 0, dispatch: 0 }]);
  });

  it("A2 같은 세션 동시 요청 5개에도 7건", async () => {
    const shop = shopClient(t.app);
    const results = await Promise.all(
      Array.from({ length: 5 }, () => shop.get("view/stock")),
    );
    expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    expect(await samples(shop.session)).toBe(7);
    // 다시 열어도 늘지 않는다
    await shop.get("view/orders");
    expect(await samples(shop.session)).toBe(7);
  });

  it("A2 샘플 주문은 고객 주문 내역(view/orders)에 나오지 않는다", async () => {
    const shop = shopClient(t.app);
    const res = await shop.get("view/orders");
    expect(res.status).toBe(200);
    expect((res.body as ShopView).orders).toEqual([]);
    expect(await samples(shop.session)).toBe(7);
  });
});

describe("A3 세션 간 격리", () => {
  it("A3 세션 A의 주문·재고·판매 상태·편성이 세션 B에 보이지 않는다", async () => {
    const a = shopClient(t.app);
    const b = shopClient(t.app);
    // 세션 A에만 상태를 만든다(주문은 고객 주문 1건)
    const orderId = randomUUID();
    await t.pool.query("INSERT INTO payments VALUES($1,11500,'shop',true)", [
      orderId,
    ]);
    await t.pool.query(
      "INSERT INTO shop_orders(id,session,receipt,stage) VALUES($1,$2,$3,'결제완료')",
      [orderId, a.session, { total: 11500, items: [] }],
    );
    await t.pool.query("INSERT INTO shop_stock VALUES($1,'jam/small',3)", [
      a.session,
    ]);
    await t.pool.query("INSERT INTO shop_sale VALUES($1,'tea','판매중지')", [
      a.session,
    ]);
    await t.pool.query(
      "INSERT INTO shop_merch(session,kind,key,value,updated_by) VALUES($1,'blurbs','jam',$2,'MD')",
      [a.session, JSON.stringify("세션 A의 소개")],
    );

    const viewA = (await a.get("view/orders")).body as ShopView;
    expect(viewA.stock).toEqual({ "jam/small": 3 });
    expect(viewA.sales).toEqual({ tea: "판매중지" });
    expect(viewA.orders.map((o) => o.id)).toEqual([orderId]);
    const merchA = (await a.get("merch")).body as MerchBody;
    expect(merchA.blurbs.jam).toBe("세션 A의 소개");
    expect(merchA.edits).toEqual([
      expect.objectContaining({ kind: "blurbs", key: "jam", by: "MD" }),
    ]);

    const viewB = await b.get("view/orders");
    expect(viewB.body).toEqual({ stock: {}, sales: {}, orders: [] });
    const merchB = await b.get("merch");
    expect(merchB.status).toBe(200);
    const merchBBody = merchB.body as MerchBody;
    expect(merchBBody.blurbs.jam).toBe("과육을 살려 졸인 딸기 프리저브");
    expect(merchBBody.edits).toEqual([]);
    // B를 열어도 A의 샘플은 그대로 7건
    expect(await samples(a.session)).toBe(7);
    expect(await samples(b.session)).toBe(7);
  });
});
