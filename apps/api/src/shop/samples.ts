// 처음 연 체험 세션에 샘플 주문 7건을 만든다. 관리자가 할 일(출고, 송장, 문의, 승인 복구 …)이 처음부터 보이게 하려는 값이다.
// 샘플은 고객 주문 내역에는 나오지 않는다. 카탈로그의 초기 재고는 이 샘플들이 이미 반영된 출발점이다.
import { randomUUID } from "node:crypto";
import { addresses, deliveryNotes } from "@afternoon/catalog";
import type { Db } from "../db/db";
import { initialApproval, record } from "../ledger/ledger";
import { checkedItems, orderQuote } from "./catalog";

interface SampleCase {
  key: string;
  stage: string;
  recipient: string;
  giftBag?: boolean;
  inquiry?: string;
}

const SAMPLES: SampleCase[] = [
  { key: "butter/salted", stage: "결제완료", recipient: "김하늘" },
  {
    key: "tea-gift/tin3",
    stage: "결제완료",
    recipient: "이새봄",
    giftBag: true,
  },
  { key: "matcha-financier/box4", stage: "배송준비중", recipient: "박지우" },
  {
    key: "tea/ten",
    stage: "배송중",
    recipient: "최한결",
    inquiry: "배송 예정일 문의",
  },
  { key: "jam/small", stage: "배송완료", recipient: "정온유" },
  { key: "cake/half", stage: "취소완료", recipient: "윤다솜" },
  { key: "butter-cookie/tin", stage: "승인 확인 중", recipient: "한여름" },
];

/** 이미 만들었으면 아무것도 하지 않는다. 같은 세션 동시 요청은 shop_seeded 기본 키에서 하나만 통과한다 */
export async function ensureSamples(db: Db, session: string): Promise<void> {
  const seeded = await db.query("SELECT 1 FROM shop_seeded WHERE session=$1", [
    session,
  ]);
  if (seeded.rowCount) return;
  await db.transaction(async (tx) => {
    const inserted = await tx.query(
      "INSERT INTO shop_seeded(session) VALUES($1) ON CONFLICT DO NOTHING",
      [session],
    );
    if (!inserted.rowCount) return;

    for (const [index, sample] of SAMPLES.entries()) {
      const id = randomUUID();
      const pending = sample.stage === "승인 확인 중";
      const canceled = sample.stage === "취소완료";
      const shipped = ["배송중", "배송완료"].includes(sample.stage);
      const receipt = {
        ...orderQuote(checkedItems([{ key: sample.key, qty: 1 }])),
        recipient: sample.recipient,
        address: addresses[index % addresses.length],
        note: deliveryNotes[0],
        giftBag: sample.giftBag ?? false,
        simulateFailure: pending,
      };
      await tx.query("INSERT INTO payments VALUES($1,$2,'shop',false)", [
        id,
        receipt.total,
      ]);
      await tx.query("INSERT INTO payment_approvals VALUES($1,$2,$3)", [
        id,
        receipt.total,
        canceled ? "CANCELED" : "DONE",
      ]);
      await tx.query(
        `INSERT INTO shop_orders(id,session,receipt,stage,tracking,sample,inquiry,refund,created)
          VALUES($1,$2,$3,$4,$5,true,$6,$7,now()-($8::int * interval '1 day'))`,
        [
          id,
          session,
          receipt,
          sample.stage,
          shipped ? "SAMPLE-" + id.slice(0, 8) : null,
          sample.inquiry ?? null,
          canceled ? { amount: receipt.total, items: receipt.items } : null,
          index + 1,
        ],
      );
      if (canceled) await record(tx, id, "가상 환불 완료 · 옵션 재고 복구");
      else await initialApproval(tx, id, pending);
    }
  });
}
