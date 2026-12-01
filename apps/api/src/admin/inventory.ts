import { skus } from "../shop/catalog";
import type { Db } from "../db/db";

export const SALE_STATUSES = ["판매중", "판매중지", "숨김"] as const;
export type SaleStatus = (typeof SALE_STATUSES)[number];

/** MD가 보는 옵션 한 줄. 재고·판매 상태는 상점이 읽는 값과 같다 */
export interface InventoryRow {
  key: string;
  product: string;
  productId: string;
  brand: string;
  option: string;
  stock: number;
  price: number;
  sale: string;
}

/** 모든 옵션의 현재 재고와 상품 판매 상태. 저장된 행이 없으면 카탈로그 초기 재고·판매중 */
export async function inventoryOf(
  db: Db,
  session: string,
): Promise<InventoryRow[]> {
  const [stock, sales] = await Promise.all([
    db.query<{ sku: string; qty: number }>(
      "SELECT sku,qty FROM shop_stock WHERE session=$1",
      [session],
    ),
    db.query<{ product: string; status: string }>(
      "SELECT product,status FROM shop_sale WHERE session=$1",
      [session],
    ),
  ]);
  const counts = new Map(stock.rows.map((r) => [r.sku, r.qty]));
  const status = new Map(sales.rows.map((r) => [r.product, r.status]));
  return [...skus].map(([key, { product, variant }]) => ({
    key,
    product: product.name,
    productId: product.id,
    brand: product.brand,
    option: variant.label,
    stock: counts.get(key) ?? variant.stock,
    price: variant.price,
    sale: status.get(product.id) ?? "판매중",
  }));
}
