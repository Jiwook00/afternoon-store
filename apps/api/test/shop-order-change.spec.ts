import { ShopService } from "../src/shop/shop.service";
import { count, shopClient, startApp, type TestApp } from "./support/app";

// 관리자(CS) 화면이 쓸 주문 상태 변경. 경로·권한은 관리자 API에서 따로 검사하고, 여기서는 상태 규칙만 본다
let t: TestApp;
let shop: ShopService;
beforeAll(async () => {
  t = await startApp();
  shop = t.app.get(ShopService);
});
afterAll(async () => {
  await t.close();
});

async function sampleOf(session: string, stage: string): Promise<string> {
  const result = await t.pool.query<{ id: string }>(
    "SELECT id FROM shop_orders WHERE session=$1 AND sample AND stage=$2 LIMIT 1",
    [session, stage],
  );
  const id = result.rows[0]?.id;
  if (!id) throw new Error("샘플 없음: " + stage);
  return id;
}

async function stageOf(id: string): Promise<string | undefined> {
  const result = await t.pool.query<{ stage: string }>(
    "SELECT stage FROM shop_orders WHERE id=$1",
    [id],
  );
  return result.rows[0]?.stage;
}

async function newSession(): Promise<string> {
  const client = shopClient(t.app);
  await client.get("view/stock");
  return client.session;
}

describe("D3 배송 전환 규칙", () => {
  it("D3 결제완료→배송준비중→배송중(샘플 송장)→배송완료, 순서를 어기면 409", async () => {
    const session = await newSession();
    const id = await sampleOf(session, "결제완료");
    await expect(shop.changeOrder(session, id, "ship")).rejects.toMatchObject({
      status: 409,
    });
    await shop.changeOrder(session, id, "pack");
    expect(await stageOf(id)).toBe("배송준비중");
    await expect(
      shop.changeOrder(session, id, "ship", { tracking: "SAMPLE-00000000" }),
    ).rejects.toMatchObject({ status: 400 });
    await shop.changeOrder(session, id, "ship", {
      tracking: "SAMPLE-" + id.slice(0, 8),
    });
    expect(await stageOf(id)).toBe("배송중");
    await shop.changeOrder(session, id, "deliver");
    expect(await stageOf(id)).toBe("배송완료");
    await expect(
      shop.changeOrder(session, id, "deliver"),
    ).rejects.toMatchObject({ status: 409 });
  });
});

describe("D4 승인 확인 필요 주문 복구", () => {
  it("D4 승인을 대조한 뒤 결제완료와 출고 1건, 다시 눌러도 1건", async () => {
    const session = await newSession();
    const id = await sampleOf(session, "승인 확인 중");
    const after = await shop.changeOrder(session, id, "recover");
    expect(after).toMatchObject({ paid: true, applied: 1, dispatch: 1 });
    expect(await stageOf(id)).toBe("결제완료");
    await expect(
      shop.changeOrder(session, id, "recover"),
    ).rejects.toMatchObject({ status: 409 });
    expect(await count(t.pool, "dispatches WHERE order_id=$1", [id])).toBe(1);
  });

  it("D4 승인 금액이 결제 금액과 다르면 409, 반영하지 않는다", async () => {
    const session = await newSession();
    const id = await sampleOf(session, "승인 확인 중");
    await t.pool.query(
      "UPDATE payment_approvals SET amount=amount+1 WHERE order_id=$1",
      [id],
    );
    await expect(
      shop.changeOrder(session, id, "recover"),
    ).rejects.toMatchObject({ status: 409 });
    expect(await stageOf(id)).toBe("승인 확인 중");
    expect(await count(t.pool, "dispatches WHERE order_id=$1", [id])).toBe(0);
  });
});

describe("D5 CS 취소", () => {
  it("D5 샘플 결제완료 주문도 취소되고, 재고 행이 없으면 초기 재고에 더한다", async () => {
    const session = await newSession();
    // 첫 샘플(결제완료)은 가염 버터 1개, 초기 재고 7
    const id = await sampleOf(session, "결제완료");
    const sku = await t.pool.query<{ key: string }>(
      "SELECT receipt->'items'->0->>'key' AS key FROM shop_orders WHERE id=$1",
      [id],
    );
    await shop.changeOrder(session, id, "cancel");
    const stock = await t.pool.query<{ qty: number }>(
      "SELECT qty FROM shop_stock WHERE session=$1 AND sku=$2",
      [session, sku.rows[0]?.key],
    );
    expect(sku.rows[0]?.key).toBe("butter/salted");
    expect(stock.rows[0]?.qty).toBe(8);
    expect(await stageOf(id)).toBe("취소완료");
  });

  it("D5 다른 세션의 주문은 404", async () => {
    const a = await newSession();
    const b = await newSession();
    const id = await sampleOf(a, "결제완료");
    await expect(shop.changeOrder(b, id, "cancel")).rejects.toMatchObject({
      status: 404,
    });
  });
});
