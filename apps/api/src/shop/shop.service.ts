import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { cleanMerch, mergeMerch, type Merch } from "@afternoon/catalog";
import { Db } from "../db/db";
import {
  applyApproval,
  initialApproval,
  lookupApproval,
  record,
  snapshot,
  type LedgerSnapshot,
} from "../ledger/ledger";
import {
  TOSS_CONFIG,
  type TossConfig,
  widgetKeys,
} from "../payments/toss/toss.config";
import { orderQuote, skus, type ReceiptItem } from "./catalog";
import { CLOCK, type Clock } from "./clock";
import { parseOrderInput } from "./order-input";
import { ensureSamples } from "./samples";
import { reserveStock } from "./stock";

/** 주문 상태 변경. cancel은 고객과 CS, 나머지는 CS 업무다 */
export type OrderAction = "cancel" | "recover" | "pack" | "ship" | "deliver";

/** 배송 단계 전환: [지금 단계, 다음 단계] */
const TRANSITIONS: Record<Exclude<OrderAction, "cancel">, [string, string]> = {
  recover: ["승인 확인 중", "결제완료"],
  pack: ["결제완료", "배송준비중"],
  ship: ["배송준비중", "배송중"],
  deliver: ["배송중", "배송완료"],
};

/** 토스 테스트 결제는 가상 환불·승인 복구 없이 배송 작업만 한다 */
const TOSS_ACTIONS: OrderAction[] = ["pack", "ship", "deliver"];

/** 토스 결제창을 여는 데 필요한 값. client는 공개 가능한 클라이언트 키다 */
export interface TossOrder {
  id: string;
  client: string;
  amount: number;
}

interface LockedOrder {
  stage: string;
  receipt: { method?: string; total: number; items: ReceiptItem[] };
  sample: boolean;
}

export interface ShopView {
  /** SKU → 남은 수량. 행이 없는 SKU는 카탈로그 초기 재고 그대로다 */
  stock: Record<string, number>;
  /** 상품 id → 판매 상태. 행이 없으면 판매중 */
  sales: Record<string, string>;
  orders: CustomerOrder[];
}

export interface CustomerOrder {
  id: string;
  receipt: unknown;
  stage: string;
  tracking: string | null;
  created: Date;
  dispatch: number;
}

export interface MerchEdit {
  kind: string;
  key: string;
  by: string;
  at: Date;
}

interface MerchRow {
  kind: string;
  key: string;
  value: unknown;
  updated_by: string;
  updated_at: Date;
}

@Injectable()
export class ShopService {
  constructor(
    private readonly db: Db,
    @Inject(TOSS_CONFIG) private readonly toss: TossConfig,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** 상점 화면이 읽는 상태. 처음 연 세션이면 샘플 주문부터 만든다 */
  async view(session: string, withOrders: boolean): Promise<ShopView> {
    await ensureSamples(this.db, session);
    const [stock, sales, orders] = await Promise.all([
      this.db.query<{ sku: string; qty: number }>(
        "SELECT sku,qty FROM shop_stock WHERE session=$1",
        [session],
      ),
      this.db.query<{ product: string; status: string }>(
        "SELECT product,status FROM shop_sale WHERE session=$1",
        [session],
      ),
      withOrders ? this.orders(session) : [],
    ]);
    return {
      stock: Object.fromEntries(stock.rows.map((r) => [r.sku, r.qty])),
      sales: Object.fromEntries(sales.rows.map((r) => [r.product, r.status])),
      orders,
    };
  }

  /** 고객 주문 내역(샘플 제외, 최근 순) */
  private async orders(session: string): Promise<CustomerOrder[]> {
    const result = await this.db.query<CustomerOrder>(
      `SELECT id,receipt,stage,tracking,created,
        (SELECT count(*)::int FROM dispatches WHERE order_id=shop_orders.id) AS dispatch
       FROM shop_orders WHERE session=$1 AND NOT sample ORDER BY created DESC`,
      [session],
    );
    return result.rows;
  }

  /**
   * 가상 결제 주문. 배송 주문과 픽업 주문이 같은 경로다. 금액은 서버가 catalog로 다시 계산하고, 재고 차감·주문·장부를 한 트랜잭션에 쓴다.
   * 같은 주문번호를 같은 내용으로 다시 보내면 같은 id를 돌려준다(화면 재시도). 내용이 다르면 409.
   */
  async createOrder(
    session: string,
    body: unknown,
  ): Promise<{ id: string } | TossOrder> {
    const input = parseOrderInput(body, this.clock());
    await ensureSamples(this.db, session);
    // 픽업 주문은 배송지·메모 대신 매장과 픽업 시간을 영수증에 담는다(결정 022)
    const receipt = {
      ...orderQuote(input.items, "pickup" in input.receive),
      ...input.receive,
      simulateFailure: input.simulateFailure,
      giftBag: input.giftBag,
    };
    if (input.method === "toss")
      return this.createTossOrder(session, input.amount, receipt);
    return this.db.transaction(async (tx) => {
      const inserted = await tx.query(
        "INSERT INTO payments VALUES($1,$2,'shop',false) ON CONFLICT DO NOTHING",
        [input.id, receipt.total],
      );
      if (!inserted.rowCount) {
        // giftBag이 없던 영수증도 false로 보고 비교한다
        const prior = await tx.query(
          `SELECT id FROM shop_orders WHERE id=$1 AND session=$2 AND NOT sample
            AND ('{"giftBag":false}'::jsonb || receipt)=$3::jsonb`,
          [input.id, session, receipt],
        );
        if (!prior.rowCount)
          throw new ConflictException("주문 정보가 변경됐습니다.");
        return { id: input.id };
      }
      await reserveStock(tx, session, input.items);
      await tx.query(
        "INSERT INTO shop_orders(id,session,receipt,stage) VALUES($1,$2,$3,$4)",
        [
          input.id,
          session,
          receipt,
          input.simulateFailure ? "승인 확인 중" : "결제완료",
        ],
      );
      // 가상 결제는 결제사 대신 서버가 승인 기록을 남긴다
      await tx.query("INSERT INTO payment_approvals VALUES($1,$2,'DONE')", [
        input.id,
        receipt.total,
      ]);
      await initialApproval(tx, input.id, input.simulateFailure);
      return { id: input.id };
    });
  }

  /**
   * 토스 결제 시도를 준비한다. 재고는 아직 건드리지 않고, 결제창 복귀 후 승인 직전에 확보한다.
   * 화면이 본 금액이 서버 금액과 다르면 409(가격이 바뀐 사이 결제창을 열지 않게).
   */
  private async createTossOrder(
    session: string,
    amount: unknown,
    receipt: { total: number } & Record<string, unknown>,
  ): Promise<TossOrder> {
    const { client } = widgetKeys(this.toss);
    if (amount !== receipt.total)
      throw new ConflictException(
        "주문 금액이 변경되었습니다. 주문서를 다시 열어 주세요.",
      );
    const id = randomUUID();
    await this.db.transaction(async (tx) => {
      await tx.query("INSERT INTO payments VALUES($1,$2,'shop-toss',false)", [
        id,
        receipt.total,
      ]);
      await tx.query(
        "INSERT INTO shop_toss(id,session,receipt) VALUES($1,$2,$3)",
        [id, session, { ...receipt, method: "toss" }],
      );
    });
    return { id, client, amount: receipt.total };
  }

  /**
   * 주문 상태를 바꾼다. 주문 행을 잠근 채 지금 단계를 확인하므로 동시 요청이 겹쳐도 한 번만 바뀐다.
   * `customer`면 고객 요청이라 샘플 주문은 보이지 않는다(404).
   */
  changeOrder(
    session: string,
    id: string,
    action: OrderAction,
    body: { tracking?: unknown } = {},
    customer = false,
  ): Promise<LedgerSnapshot> {
    return this.db.transaction(async (tx) => {
      const row = (
        await tx.query<LockedOrder>(
          "SELECT stage,receipt,sample FROM shop_orders WHERE session=$1 AND id=$2 FOR UPDATE",
          [session, id],
        )
      ).rows[0];
      if (!row || (customer && row.sample)) throw new NotFoundException();
      if (row.receipt.method === "toss" && !TOSS_ACTIONS.includes(action))
        throw new ConflictException(
          "테스트 결제는 가상 결제 작업을 지원하지 않습니다.",
        );

      if (action === "cancel") {
        if (row.stage === "취소완료") return snapshot(tx, id);
        if (row.stage !== "결제완료")
          throw new ConflictException("결제완료 주문만 취소할 수 있습니다.");
        for (const item of row.receipt.items) {
          // 재고 행이 없으면(샘플 주문) 초기 재고에 더한 값으로 만든다
          const initial = skus.get(item.key)?.variant.stock ?? 0;
          await tx.query(
            `INSERT INTO shop_stock VALUES($1,$2,$4)
              ON CONFLICT(session,sku) DO UPDATE SET qty=shop_stock.qty+$3`,
            [session, item.key, item.qty, initial + item.qty],
          );
        }
        await tx.query(
          "UPDATE payment_approvals SET status='CANCELED' WHERE order_id=$1",
          [id],
        );
        await tx.query("UPDATE payments SET paid=false WHERE id=$1", [id]);
        await tx.query("DELETE FROM dispatches WHERE order_id=$1", [id]);
        await tx.query(
          "UPDATE shop_orders SET stage='취소완료', refund=$2 WHERE id=$1",
          [id, { amount: row.receipt.total, items: row.receipt.items }],
        );
        await record(tx, id, "가상 환불 완료 · 옵션 재고 복구");
        return snapshot(tx, id);
      }

      const [from, to] = TRANSITIONS[action];
      if (row.stage !== from)
        throw new ConflictException("현재 주문 상태를 확인해 주세요.");
      if (action === "ship") {
        // 샘플 송장 번호만 받는다(실제 송장 번호를 받지 않는다)
        if (body.tracking !== "SAMPLE-" + id.slice(0, 8))
          throw new BadRequestException("샘플 송장을 선택해 주세요.");
        await tx.query("UPDATE shop_orders SET tracking=$2 WHERE id=$1", [
          id,
          body.tracking,
        ]);
      }
      if (action === "recover") {
        // 승인 기록과 결제 금액을 대조한 뒤에만 이어서 반영한다
        const approval = await lookupApproval(tx, id);
        const payment = await tx.query<{ amount: number }>(
          "SELECT amount FROM payments WHERE id=$1",
          [id],
        );
        if (
          approval?.status !== "DONE" ||
          approval.amount !== payment.rows[0]?.amount
        )
          throw new ConflictException("승인 대조 실패");
        await record(tx, id, "주문번호·승인 금액·승인 완료 대조 일치");
        await applyApproval(tx, id, id);
      }
      await tx.query("UPDATE shop_orders SET stage=$2 WHERE id=$1", [id, to]);
      return snapshot(tx, id);
    });
  }

  /** MD 편성. 저장된 값이 없으면 카탈로그 기본값이다. edits는 지금 반영 중인 저장 행 */
  async merch(session: string): Promise<Merch & { edits: MerchEdit[] }> {
    const { rows } = await this.db.query<MerchRow>(
      "SELECT kind,key,value,updated_by,updated_at FROM shop_merch WHERE session=$1 ORDER BY updated_at",
      [session],
    );
    return {
      ...mergeMerch(rows),
      edits: rows
        .filter((r) => cleanMerch(r.kind, r.key, r.value) !== undefined)
        .map((r) => ({
          kind: r.kind,
          key: r.key,
          by: r.updated_by,
          at: r.updated_at,
        })),
    };
  }
}
