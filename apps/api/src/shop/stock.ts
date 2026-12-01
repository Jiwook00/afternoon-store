import { ConflictException } from "@nestjs/common";
import type { Tx } from "../db/db";
import type { CheckedItem } from "./catalog";

/**
 * 판매 상태를 확인하고 옵션 재고를 조건부로 뺀다. 하나라도 모자라면 409이고,
 * 호출한 트랜잭션이 되돌려 앞에서 뺀 품목도 돌아간다.
 * 재고 행은 처음 쓸 때 카탈로그 초기 재고로 만든다. items는 SKU 순으로 정렬돼 있어 잠금 순서가 같다.
 */
export async function reserveStock(
  tx: Tx,
  session: string,
  items: CheckedItem[],
): Promise<void> {
  for (const product of new Set(items.map((i) => i.product.id))) {
    await tx.query(
      "INSERT INTO shop_sale VALUES($1,$2,'판매중') ON CONFLICT DO NOTHING",
      [session, product],
    );
    // 판매 상태를 바꾸는 쪽(MD)과 겹치지 않게 공유 잠금으로 읽는다
    const sale = await tx.query<{ status: string }>(
      "SELECT status FROM shop_sale WHERE session=$1 AND product=$2 FOR SHARE",
      [session, product],
    );
    if (sale.rows[0]?.status !== "판매중")
      throw new ConflictException("판매가 중지된 상품입니다.");
  }
  for (const { key, product, variant, qty } of items) {
    await tx.query(
      "INSERT INTO shop_stock VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
      [session, key, variant.stock],
    );
    const reserved = await tx.query(
      "UPDATE shop_stock SET qty=qty-$3 WHERE session=$1 AND sku=$2 AND qty >= $3",
      [session, key, qty],
    );
    if (!reserved.rowCount)
      throw new ConflictException({
        statusCode: 409,
        code: "INSUFFICIENT_STOCK",
        message: `${product.name} ${variant.label} 재고가 부족합니다. 장바구니에서 수량을 확인해 주세요.`,
      });
  }
}
