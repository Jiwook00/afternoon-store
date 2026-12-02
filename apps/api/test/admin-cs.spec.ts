import { randomUUID } from "node:crypto";
import { addresses, deliveryNotes, products } from "@afternoon/catalog";
import { TOSS_CONFIG, type TossConfig } from "../src/payments/toss/toss.config";
import { adminCall, openAdmin, type AdminClient } from "./support/admin";
import {
  count,
  randomIp,
  shopClient,
  startApp,
  type TestApp,
} from "./support/app";
import { startTossMock, type TossMock } from "./support/toss-mock";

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
  });
});
afterAll(async () => {
  await t.close();
  await toss.close();
});

interface AdminOrder {
  id: string;
  stage: string;
  tracking: string | null;
  created: string;
  inquiry: string | null;
  closed: boolean;
  refund: { amount: number; items: unknown[] } | null;
  recipient: string;
  address: string;
  method: string;
  total: number;
  items: { key: string; qty: number }[];
  cold: boolean;
  giftBag: boolean;
}

interface Tasks {
  payment: number;
  dispatch: number;
  cold: number;
  pickup: number;
  tracking: number;
  inquiry: number;
  low: number;
}

const ORIGINAL_NAMES = [
  "김하늘",
  "이새봄",
  "박지우",
  "최한결",
  "정온유",
  "윤다솜",
  "한여름",
];
const initialStock = (key: string) => {
  const [productId, variantId] = key.split("/");
  return (
    products
      .find((p) => p.id === productId)
      ?.variants.find((v) => v.id === variantId)?.stock ?? -1
  );
};

async function ordersOf(cs: AdminClient): Promise<AdminOrder[]> {
  return (await cs.get("orders").expect(200)).body as AdminOrder[];
}

async function sample(cs: AdminClient, stage: string): Promise<AdminOrder> {
  const found = (await ordersOf(cs)).find((o) => o.stage === stage);
  if (!found) throw new Error("샘플 없음: " + stage);
  return found;
}

const act = (cs: AdminClient, id: string, body: object) =>
  cs.post(`orders/${id}/action`, body);

/** 같은 체험 공간에서 토스 주문을 승인까지 마친다(결제완료) */
async function paidTossOrder(cs: AdminClient): Promise<string> {
  const shop = shopClient(t.app, cs.session);
  const res = await shop.post("orders", {
    id: randomUUID(),
    address: addresses[0],
    note: deliveryNotes[0],
    simulateFailure: false,
    items: [{ key: "jam/small", qty: 1 }],
    method: "toss",
    amount: 11_500,
  });
  const id = (res.body as { id: string }).id;
  await shop
    .post("toss/confirm", {
      orderId: id,
      paymentKey: `done-${randomUUID()}`,
      amount: 11_500,
    })
    .expect(201);
  return id;
}

describe("C1·C5 CS 경로의 인증과 역할", () => {
  it("비로그인은 401, MD는 403(주문·상세·작업·문의·열람·기록)", async () => {
    const md = await openAdmin(t.app, "MD");
    const id = randomUUID();
    const base = { session: randomUUID(), ip: randomIp() };
    const routes: ["get" | "post", string][] = [
      ["get", "orders"],
      ["get", `orders/${id}`],
      ["post", `orders/${id}/action`],
      ["post", `orders/${id}/resolve`],
      ["post", `orders/${id}/address`],
      ["get", `orders/${id}/audit`],
    ];
    for (const [method, path] of routes) {
      await adminCall(t.app, method, path, base).expect(401);
      const res = await (method === "get" ? md.get(path) : md.post(path));
      expect(res.status).toBe(403);
    }
    await adminCall(t.app, "get", "tasks", base).expect(401);
  });
});

describe("D8 tasks 집계", () => {
  it("D8 샘플 7건 기준 결제 확인 1, 출고 대기 2, 냉장 1, 송장 1, 문의 1", async () => {
    const cs = await openAdmin(t.app, "CS");
    const res = await cs.get("tasks").expect(200);
    expect(res.body).toMatchObject({
      payment: 1,
      dispatch: 2,
      cold: 1,
      tracking: 1,
      inquiry: 1,
    });
  });

  it("D8 MD도 같은 집계를 본다(처음 연 체험 공간이면 샘플이 만들어진다)", async () => {
    const md = await openAdmin(t.app, "MD");
    const res = await md.get("tasks").expect(200);
    expect(res.body).toMatchObject({ payment: 1, dispatch: 2, tracking: 1 });
    expect(
      await count(t.pool, "shop_orders WHERE session=$1", [md.session]),
    ).toBe(7);
  });

  it("D8 처리하면 숫자가 따라 바뀐다", async () => {
    const cs = await openAdmin(t.app, "CS");
    const cold = await sample(cs, "결제완료");
    await act(cs, cold.id, { action: "pack" }).expect(201);
    const res = await cs.get("tasks").expect(200);
    expect(res.body).toMatchObject({ dispatch: 1, tracking: 2 });
  });

  it("D9 결제완료 픽업 주문은 출고 대기·냉장에 들어가지 않고 픽업 준비로 따로 센다", async () => {
    const cs = await openAdmin(t.app, "CS");
    await cs.get("tasks").expect(200); // 샘플 7건
    const pickup = {
      store: "uji-hours-tea-house",
      at: "2026-12-03T11:30+09:00",
    };
    const items = [
      {
        key: "matcha-financier/box4",
        name: "말차 휘낭시에",
        label: "상자",
        price: 18_000,
        qty: 1,
      },
    ];
    for (const stage of ["결제완료", "결제완료", "승인 확인 중"]) {
      const id = randomUUID();
      await t.pool.query("INSERT INTO payments VALUES($1,18000,'shop',true)", [
        id,
      ]);
      await t.pool.query(
        "INSERT INTO shop_orders(id,session,receipt,stage) VALUES($1,$2,$3,$4)",
        [id, cs.session, { total: 18_000, fee: 0, items, pickup }, stage],
      );
    }
    const res = await cs.get("tasks").expect(200);
    expect(res.body).toMatchObject({
      payment: 2,
      dispatch: 2,
      cold: 1,
      pickup: 2,
    });
  });

  it("D8 재고 부족·판매중지 옵션 수(low)가 MD의 변경을 따라간다", async () => {
    const md = await openAdmin(t.app, "MD");
    const before = ((await md.get("tasks").expect(200)).body as Tasks).low;
    const rows = (await md.get("inventory").expect(200)).body as {
      key: string;
      stock: number;
      sale: string;
    }[];
    const target = rows.find((r) => r.stock > 2 && r.sale === "판매중");
    if (!target) throw new Error("재고가 넉넉한 옵션 없음");
    await md
      .post("inventory", { key: target.key, before: target.stock, qty: 1 })
      .expect(201);
    expect(((await md.get("tasks").expect(200)).body as Tasks).low).toBe(
      before + 1,
    );
  });
});

describe("D3 CS 배송 전환", () => {
  it("D3 결제완료→배송준비중→배송중(샘플 송장)→배송완료, 순서를 어기면 409", async () => {
    const cs = await openAdmin(t.app, "CS");
    const { id } = await sample(cs, "결제완료");
    await act(cs, id, {
      action: "ship",
      tracking: "SAMPLE-" + id.slice(0, 8),
    }).expect(409);
    await act(cs, id, { action: "pack" }).expect(201);
    await act(cs, id, { action: "pack" }).expect(409);
    await act(cs, id, { action: "ship", tracking: "SAMPLE-00000000" }).expect(
      400,
    );
    await act(cs, id, { action: "ship" }).expect(400);
    await act(cs, id, {
      action: "ship",
      tracking: "SAMPLE-" + id.slice(0, 8),
    }).expect(201);
    await act(cs, id, { action: "deliver" }).expect(201);
    await act(cs, id, { action: "deliver" }).expect(409);
    const after = (await ordersOf(cs)).find((o) => o.id === id);
    expect(after).toMatchObject({
      stage: "배송완료",
      tracking: "SAMPLE-" + id.slice(0, 8),
    });
  });

  it("D3 같은 전환을 동시에 보내면 하나만 된다", async () => {
    const cs = await openAdmin(t.app, "CS");
    const { id } = await sample(cs, "결제완료");
    const results = await Promise.all(
      [0, 1].map(() => act(cs, id, { action: "pack" })),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it("D3 토스 주문도 배송 작업을 할 수 있다", async () => {
    const cs = await openAdmin(t.app, "CS");
    const id = await paidTossOrder(cs);
    expect((await ordersOf(cs)).find((o) => o.id === id)).toMatchObject({
      stage: "결제완료",
      method: "toss",
    });
    await act(cs, id, { action: "pack" }).expect(201);
    await act(cs, id, {
      action: "ship",
      tracking: "SAMPLE-" + id.slice(0, 8),
    }).expect(201);
    await act(cs, id, { action: "deliver" }).expect(201);
    expect((await ordersOf(cs)).find((o) => o.id === id)?.stage).toBe(
      "배송완료",
    );
  });

  it.each([
    ["없는 작업", { action: "refund" }],
    ["작업 없음", {}],
    ["문자가 아님", { action: 1 }],
  ])("D3 잘못된 작업(%s)은 400", async (_name, body) => {
    const cs = await openAdmin(t.app, "CS");
    const { id } = await sample(cs, "결제완료");
    await act(cs, id, body).expect(400);
  });

  it("D3 주문 번호가 UUID가 아니면 400, 이 체험 공간의 주문이 아니면 404", async () => {
    const cs = await openAdmin(t.app, "CS");
    const other = await openAdmin(t.app, "CS");
    await act(cs, "nope", { action: "pack" }).expect(400);
    const { id } = await sample(other, "결제완료");
    await act(cs, id, { action: "pack" }).expect(404);
    await cs.get(`orders/${id}`).expect(404);
    expect((await ordersOf(other)).find((o) => o.id === id)?.stage).toBe(
      "결제완료",
    );
  });
});

describe("D4 승인 확인 필요 주문 복구", () => {
  it("D4 승인을 대조한 뒤 결제완료와 출고 1건, 다시 눌러도 1건", async () => {
    const cs = await openAdmin(t.app, "CS");
    const { id } = await sample(cs, "승인 확인 중");
    expect(await count(t.pool, "dispatches WHERE order_id=$1", [id])).toBe(0);
    const res = await act(cs, id, { action: "recover" }).expect(201);
    expect(res.body).toMatchObject({ paid: true, applied: 1, dispatch: 1 });
    await act(cs, id, { action: "recover" }).expect(409);
    expect(await count(t.pool, "dispatches WHERE order_id=$1", [id])).toBe(1);
    expect((await ordersOf(cs)).find((o) => o.id === id)?.stage).toBe(
      "결제완료",
    );
  });

  it("D4 승인 금액이 결제 금액과 다르면 복구하지 않는다", async () => {
    const cs = await openAdmin(t.app, "CS");
    const { id } = await sample(cs, "승인 확인 중");
    await t.pool.query(
      "UPDATE payment_approvals SET amount=amount+1 WHERE order_id=$1",
      [id],
    );
    await act(cs, id, { action: "recover" }).expect(409);
    expect(await count(t.pool, "dispatches WHERE order_id=$1", [id])).toBe(0);
  });
});

describe("D5 CS 취소", () => {
  it("D5 결제완료 주문을 취소하면 재고가 한 번 복구되고, 두 번 취소해도 한 번", async () => {
    const cs = await openAdmin(t.app, "CS");
    const order = await sample(cs, "결제완료");
    const item = order.items[0];
    if (!item) throw new Error("품목 없음");
    const view = async () =>
      (await shopClient(t.app, cs.session).get("view/stock")).body as {
        stock: Record<string, number>;
      };
    const before = (await view()).stock[item.key] ?? initialStock(item.key);
    await act(cs, order.id, { action: "cancel" }).expect(201);
    expect((await view()).stock[item.key]).toBe(before + item.qty);
    await act(cs, order.id, { action: "cancel" }).expect(201);
    expect((await view()).stock[item.key]).toBe(before + item.qty);
    const after = (await ordersOf(cs)).find((o) => o.id === order.id);
    expect(after).toMatchObject({ stage: "취소완료" });
    expect(after?.refund).toMatchObject({ amount: order.total });
  });

  it("D5 결제완료가 아닌 주문은 취소할 수 없다(409)", async () => {
    const cs = await openAdmin(t.app, "CS");
    for (const stage of ["배송준비중", "배송중", "배송완료", "승인 확인 중"]) {
      const { id } = await sample(cs, stage);
      await act(cs, id, { action: "cancel" }).expect(409);
    }
  });

  it("D5 토스 주문은 취소·복구 모두 409", async () => {
    const cs = await openAdmin(t.app, "CS");
    const id = await paidTossOrder(cs);
    await act(cs, id, { action: "cancel" }).expect(409);
    await act(cs, id, { action: "recover" }).expect(409);
    expect((await ordersOf(cs)).find((o) => o.id === id)?.stage).toBe(
      "결제완료",
    );
  });
});

describe("D6 개인정보", () => {
  it("D6 목록·상세는 가려진 이름과 주소만, 원문은 어디에도 없다", async () => {
    const cs = await openAdmin(t.app, "CS");
    const list = await ordersOf(cs);
    expect(list).toHaveLength(7);
    const raw = JSON.stringify(list);
    for (const name of ORIGINAL_NAMES) expect(raw).not.toContain(name);
    for (const address of addresses) expect(raw).not.toContain(address);
    expect(list.every((o) => o.address === "상세 주소 가려짐")).toBe(true);
    expect(list.map((o) => o.recipient)).toContain("김*늘");
    const detail = (await cs.get(`orders/${list[0]?.id ?? ""}`).expect(200))
      .body as AdminOrder;
    expect(detail).toMatchObject({ address: "상세 주소 가려짐" });
    expect(JSON.stringify(detail)).not.toContain(ORIGINAL_NAMES[0]);
  });

  it("D6 사유가 없거나 목록에 없으면 400이고 기록도 남지 않는다", async () => {
    const cs = await openAdmin(t.app, "CS");
    const { id } = await sample(cs, "배송중");
    for (const body of [{}, { reason: "" }, { reason: "그냥" }, { reason: 1 }])
      await cs.post(`orders/${id}/address`, body).expect(400);
    expect((await cs.get(`orders/${id}/audit`).expect(200)).body).toEqual([]);
  });

  it("D6 사유를 남기면 원문은 그 응답에만 나오고, 열람 기록에는 원문이 없다", async () => {
    const cs = await openAdmin(t.app, "CS");
    const { id } = await sample(cs, "배송중");
    const res = await cs
      .post(`orders/${id}/address`, { reason: "배송지 변경 문의" })
      .expect(201);
    expect(res.body).toEqual({
      address: expect.stringMatching(/\S/) as string,
      recipient: "최한결",
    });
    expect(addresses).toContain((res.body as { address: string }).address);

    const audit = (await cs.get(`orders/${id}/audit`).expect(200)).body as {
      account: string;
      field: string;
      reason: string;
      created: string;
    }[];
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      account: "CS",
      field: "수령인·샘플 주소",
      reason: "배송지 변경 문의",
    });
    const rawAudit = JSON.stringify(audit);
    expect(rawAudit).not.toContain("최한결");
    for (const address of addresses) expect(rawAudit).not.toContain(address);

    // 다시 열어도 목록·상세는 가려져 있다
    const list = JSON.stringify(await ordersOf(cs));
    expect(list).not.toContain("최한결");
    expect(JSON.stringify((await cs.get(`orders/${id}`)).body)).not.toContain(
      "최한결",
    );
  });

  it("D6 열람할 때마다 기록이 쌓이고 최근 것이 앞이다. 다른 주문·체험 공간 기록과 섞이지 않는다", async () => {
    const cs = await openAdmin(t.app, "CS");
    const other = await openAdmin(t.app, "CS");
    const { id } = await sample(cs, "배송중");
    const otherOrder = await sample(cs, "결제완료");
    await cs
      .post(`orders/${id}/address`, { reason: "배송지 확인 요청" })
      .expect(201);
    await cs
      .post(`orders/${id}/address`, { reason: "배송지 변경 문의" })
      .expect(201);
    await cs
      .post(`orders/${otherOrder.id}/address`, { reason: "배송지 확인 요청" })
      .expect(201);
    const audit = (await cs.get(`orders/${id}/audit`)).body as {
      reason: string;
    }[];
    expect(audit.map((a) => a.reason)).toEqual([
      "배송지 변경 문의",
      "배송지 확인 요청",
    ]);
    await other.get(`orders/${id}/audit`).expect(404);
  });
});

describe("D7 문의 처리 완료", () => {
  it("D7 문의를 처리하면 tasks의 미처리 문의 수가 준다", async () => {
    const cs = await openAdmin(t.app, "CS");
    const { id } = await sample(cs, "배송중");
    expect(((await cs.get("tasks")).body as Tasks).inquiry).toBe(1);
    const res = await cs.post(`orders/${id}/resolve`).expect(201);
    expect(res.body).toEqual({ closed: true });
    expect(((await cs.get("tasks")).body as Tasks).inquiry).toBe(0);
    expect((await ordersOf(cs)).find((o) => o.id === id)).toMatchObject({
      inquiry: "배송 예정일 문의",
      closed: true,
    });
  });

  it("D7 문의가 없는 주문은 409", async () => {
    const cs = await openAdmin(t.app, "CS");
    const { id } = await sample(cs, "결제완료");
    await cs.post(`orders/${id}/resolve`).expect(409);
  });
});

describe("CS 주문 목록", () => {
  it("샘플 7건의 상태와 환불·냉장·선물 표시", async () => {
    const cs = await openAdmin(t.app, "CS");
    const list = await ordersOf(cs);
    expect(list.map((o) => o.stage).sort()).toEqual(
      [
        "결제완료",
        "결제완료",
        "배송준비중",
        "배송중",
        "배송완료",
        "취소완료",
        "승인 확인 중",
      ].sort(),
    );
    const canceled = list.find((o) => o.stage === "취소완료");
    expect(canceled?.refund).toMatchObject({ amount: canceled?.total });
    expect(list.filter((o) => o.cold)).toHaveLength(1);
    expect(list.filter((o) => o.giftBag)).toHaveLength(1);
    expect(list.every((o) => o.method === "virtual")).toBe(true);
  });

  it("다른 체험 공간의 주문은 보이지 않는다", async () => {
    const a = await openAdmin(t.app, "CS");
    const b = await openAdmin(t.app, "CS");
    const idsA = (await ordersOf(a)).map((o) => o.id);
    const idsB = (await ordersOf(b)).map((o) => o.id);
    expect(idsA.some((id) => idsB.includes(id))).toBe(false);
  });
});
