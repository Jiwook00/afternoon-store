import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Db, type Tx } from "../../db/db";
import { applyApproval } from "../../ledger/ledger";
import { UUID } from "../../session/shop-session";
import { checkedItems, type ReceiptItem } from "../../shop/catalog";
import { reserveStock } from "../../shop/stock";
import { TossClient, type TossPayment } from "./toss.client";
import { TOSS_CONFIG, type TossConfig, widgetKeys } from "./toss.config";

/** 결제 시도 상태: ready(창 열기 전) → pending(재고 확보, 승인 중) → done | failed */
type AttemptState = "ready" | "pending" | "done" | "failed";

interface Attempt {
  state: AttemptState;
  payment_key: string | null;
  receipt: { total: number; items: ReceiptItem[] } & Record<string, unknown>;
}

const CHECKING = "승인 확인 중입니다. 같은 결제를 다시 확인해 주세요.";

/**
 * 토스 결제창에서 돌아온 결제를 승인하고 주문에 반영한다.
 *
 * 1. 트랜잭션 ①: 결제 시도 행을 잠그고 복귀 값(주문·금액·결제키)을 대조한 뒤, 처음이면 재고를 확보하고 pending으로 둔다
 * 2. 커밋 뒤 토스 호출(DB 잠금을 쥔 채 외부를 기다리지 않는다). 처음이면 승인, 이어서 하는 것이면 조회부터
 * 3. 트랜잭션 ②: 다시 잠그고 결과를 반영한다. 거절 확정이면 재고를 한 번 복구, 승인이면 장부·주문·출고
 *
 * 응답 유실·반영 실패는 pending으로 남아, 같은 복귀 요청이 오면 조회로 이어서 반영한다(재결제·즉시 복구 없음).
 */
@Injectable()
export class TossConfirmService {
  constructor(
    private readonly db: Db,
    private readonly toss: TossClient,
    @Inject(TOSS_CONFIG) private readonly config: TossConfig,
  ) {}

  async confirm(session: string, body: unknown): Promise<{ id: string }> {
    const {
      orderId: id,
      paymentKey,
      amount,
    } = (typeof body === "object" && body !== null ? body : {}) as Record<
      string,
      unknown
    >;
    if (
      typeof id !== "string" ||
      !UUID.test(id) ||
      typeof paymentKey !== "string" ||
      !paymentKey.length ||
      paymentKey.length > 200
    )
      throw new BadRequestException("결제 복귀 정보를 확인해 주세요.");
    widgetKeys(this.config);

    const locked = async (tx: Tx): Promise<Attempt> => {
      const row = (
        await tx.query<Attempt>(
          "SELECT state,payment_key,receipt FROM shop_toss WHERE id=$1 AND session=$2 FOR UPDATE",
          [id, session],
        )
      ).rows[0];
      if (
        !row ||
        row.receipt.total !== amount ||
        (row.payment_key && row.payment_key !== paymentKey)
      )
        throw new BadRequestException("주문 정보와 결제 정보가 다릅니다.");
      if (row.state === "failed")
        throw new ConflictException("승인이 거절되었습니다.");
      return row;
    };

    // ① 대조와 재고 확보
    const { state, receipt } = await this.db.transaction(async (tx) => {
      const row = await locked(tx);
      if (row.state === "ready") {
        await reserveStock(tx, session, checkedItems(row.receipt.items));
        await tx.query(
          "UPDATE shop_toss SET state='pending', payment_key=$2 WHERE id=$1",
          [id, paymentKey],
        );
      }
      return row;
    });
    if (state === "done") return { id };

    // ② 토스 호출(트랜잭션 밖). 최악 경로: 조회 → 승인 → 조회(TOSS_WORST_CASE_MS)
    let payment: TossPayment;
    try {
      const approve = () => this.toss.confirm(id, paymentKey, receipt.total);
      let response =
        state === "ready"
          ? await approve()
          : await this.toss.lookup(id, paymentKey);
      if (
        state !== "ready" &&
        (response.payment.code === "NOT_FOUND_PAYMENT" ||
          response.payment.status === "IN_PROGRESS")
      )
        response = await approve();
      payment = response.payment;
      // 승인 실패 응답은 결제 상태(거절 확정인지)를 조회해 본다
      if (!response.ok)
        payment = (await this.toss.lookup(id, paymentKey)).payment;
    } catch {
      throw new ServiceUnavailableException(CHECKING);
    }
    if (
      payment.orderId !== id ||
      payment.paymentKey !== paymentKey ||
      payment.totalAmount !== receipt.total ||
      payment.currency !== "KRW"
    )
      throw new ConflictException(CHECKING);

    // ③ 반영
    const approved = await this.db.transaction(async (tx) => {
      const row = await locked(tx);
      if (row.state === "done") return true;
      if (payment.status === "ABORTED" || payment.status === "EXPIRED") {
        for (const item of row.receipt.items)
          await tx.query(
            "UPDATE shop_stock SET qty=qty+$3 WHERE session=$1 AND sku=$2",
            [session, item.key, item.qty],
          );
        await tx.query("UPDATE shop_toss SET state='failed' WHERE id=$1", [id]);
        return false;
      }
      if (payment.status !== "DONE")
        throw new ConflictException("승인 확인 중입니다.");
      await applyApproval(tx, id, id);
      await tx.query(
        "INSERT INTO shop_orders(id,session,receipt,stage) VALUES($1,$2,$3,'결제완료')",
        [id, session, { ...row.receipt, approvedAmount: payment.totalAmount }],
      );
      await tx.query("UPDATE shop_toss SET state='done' WHERE id=$1", [id]);
      return true;
    });
    if (!approved)
      throw new ConflictException(
        "승인이 거절되었습니다. 재고를 복구했습니다.",
      );
    return { id };
  }
}
