import {
  BadRequestException,
  ConflictException,
  Injectable,
} from "@nestjs/common";
import { Db } from "../db/db";
import { skus } from "../shop/catalog";
import { products } from "@afternoon/catalog";
import {
  inventoryOf,
  SALE_STATUSES,
  type InventoryRow,
  type SaleStatus,
} from "./inventory";

const MAX_STOCK = 999;

/** MD 업무: 옵션 재고와 상품 판매 상태. 저장할 때 처음 읽은 값을 함께 보내 다른 탭의 변경을 덮어쓰지 않는다 */
@Injectable()
export class MdService {
  constructor(private readonly db: Db) {}

  inventory(session: string): Promise<InventoryRow[]> {
    return inventoryOf(this.db, session);
  }

  /** `before`가 지금 값과 다르면 409. 한 문장의 조건부 UPDATE라 동시 저장은 하나만 반영된다 */
  async saveStock(session: string, input: unknown): Promise<{ stock: number }> {
    const { key, qty, before } = (input ?? {}) as Record<string, unknown>;
    const sku = typeof key === "string" ? skus.get(key) : undefined;
    if (
      typeof key !== "string" ||
      !sku ||
      !Number.isInteger(qty) ||
      (qty as number) < 0 ||
      (qty as number) > MAX_STOCK ||
      !Number.isInteger(before)
    )
      throw new BadRequestException("재고는 0~999 사이 정수로 입력해 주세요.");
    return this.db.transaction(async (tx) => {
      await tx.query(
        "INSERT INTO shop_stock VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
        [session, key, sku.variant.stock],
      );
      const updated = await tx.query(
        "UPDATE shop_stock SET qty=$3 WHERE session=$1 AND sku=$2 AND qty=$4",
        [session, key, qty, before],
      );
      if (!updated.rowCount)
        throw new ConflictException(
          "재고가 변경됐습니다. 목록을 다시 열어 주세요.",
        );
      return { stock: qty as number };
    });
  }

  /** 상품 판매 상태(판매중·판매중지·숨김). 판매중이 아니면 상점 주문이 409다 */
  async saveSale(
    session: string,
    input: unknown,
  ): Promise<{ sale: SaleStatus }> {
    const { product, status, before } = (input ?? {}) as Record<
      string,
      unknown
    >;
    if (
      !products.some((p) => p.id === product) ||
      !isSaleStatus(status) ||
      !isSaleStatus(before)
    )
      throw new BadRequestException("판매 상태를 확인해 주세요.");
    return this.db.transaction(async (tx) => {
      await tx.query(
        "INSERT INTO shop_sale VALUES($1,$2,'판매중') ON CONFLICT DO NOTHING",
        [session, product],
      );
      const updated = await tx.query(
        "UPDATE shop_sale SET status=$3 WHERE session=$1 AND product=$2 AND status=$4",
        [session, product, status, before],
      );
      if (!updated.rowCount)
        throw new ConflictException(
          "판매 상태가 변경됐습니다. 목록을 다시 열어 주세요.",
        );
      return { sale: status };
    });
  }
}

function isSaleStatus(value: unknown): value is SaleStatus {
  return SALE_STATUSES.includes(value as SaleStatus);
}
