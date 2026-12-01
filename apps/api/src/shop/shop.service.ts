import { Injectable } from "@nestjs/common";
import { cleanMerch, mergeMerch, type Merch } from "@afternoon/catalog";
import { Db } from "../db/db";
import { ensureSamples } from "./samples";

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
  constructor(private readonly db: Db) {}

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
