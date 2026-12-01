import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { createPool } from "../src/db/pool";
import { Db } from "../src/db/db";
import {
  applyApproval,
  initialApproval,
  lookupApproval,
  snapshot,
} from "../src/ledger/ledger";

// 결제·출고 장부의 기본 규칙. 가상 주문·토스 승인·관리자 복구가 모두 이 함수를 지난다
describe("장부", () => {
  let pool: Pool;
  let db: Db;

  beforeAll(() => {
    pool = createPool();
    db = new Db(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  async function newPayment(amount = 11_500): Promise<string> {
    const id = randomUUID();
    await db.transaction(async (tx) => {
      await tx.query("INSERT INTO payments VALUES($1,$2,'shop',false)", [
        id,
        amount,
      ]);
      await tx.query("INSERT INTO payment_approvals VALUES($1,$2,'DONE')", [
        id,
        amount,
      ]);
    });
    return id;
  }

  it("B6 같은 승인을 두 번 반영해도 반영·출고는 1건", async () => {
    const id = await newPayment();
    await db.transaction((tx) => applyApproval(tx, id, id));
    const after = await db.transaction(async (tx) => {
      await applyApproval(tx, id, id);
      return snapshot(tx, id);
    });
    expect(after).toMatchObject({
      id,
      paid: true,
      mode: "shop",
      applied: 1,
      dispatch: 1,
    });
    expect(after.logs.map((log) => log.message)).toEqual([
      "주문 반영 완료 · 출고 대기 등록",
      "이미 반영한 결제 · 추가 처리 생략",
    ]);
  });

  it("B5 반영 실패를 재현하면 승인 기록은 남고 반영·출고는 0", async () => {
    const id = await newPayment();
    const after = await db.transaction(async (tx) => {
      await initialApproval(tx, id, true);
      return snapshot(tx, id);
    });
    expect(after).toMatchObject({
      paid: false,
      receipts: 1,
      applied: 0,
      dispatch: 0,
    });
    expect(after.logs.map((log) => log.message)).toEqual([
      "결제 알림 수신",
      "주문 반영 실패 재현 · 출고 보류",
    ]);
    // 결제사 쪽 승인은 그대로라 나중에 대조해 이어서 반영할 수 있다
    const approval = await db.transaction((tx) => lookupApproval(tx, id));
    expect(approval).toEqual({ order_id: id, amount: 11_500, status: "DONE" });
  });

  it("A4 정상 승인은 결제 완료와 출고 1건", async () => {
    const id = await newPayment();
    const after = await db.transaction(async (tx) => {
      await initialApproval(tx, id, false);
      return snapshot(tx, id);
    });
    expect(after).toMatchObject({
      paid: true,
      receipts: 1,
      applied: 1,
      dispatch: 1,
    });
  });

  it("트랜잭션 안에서 오류가 나면 아무것도 남지 않는다", async () => {
    const id = randomUUID();
    await expect(
      db.transaction(async (tx) => {
        await tx.query("INSERT INTO payments VALUES($1,1,'shop',false)", [id]);
        throw new Error("중간 실패");
      }),
    ).rejects.toThrow("중간 실패");
    const found = await pool.query("SELECT 1 FROM payments WHERE id=$1", [id]);
    expect(found.rowCount).toBe(0);
  });
});
