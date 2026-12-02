// 상점이 믿는 판매 조건은 @afternoon/catalog 하나다. 화면이 보낸 가격·금액은 쓰지 않는다.
import { BadRequestException } from "@nestjs/common";
import {
  products,
  quote,
  type Product,
  type Quote,
  type Variant,
} from "@afternoon/catalog";

export interface Sku {
  product: Product;
  variant: Variant;
}

/** "상품 id/옵션 id" → 상품·옵션 */
export const skus = new Map<string, Sku>(
  products.flatMap((product) =>
    product.variants.map(
      (variant) =>
        [product.id + "/" + variant.id, { product, variant }] as const,
    ),
  ),
);

export interface CheckedItem extends Sku {
  key: string;
  qty: number;
}

export interface ReceiptItem {
  key: string;
  name: string;
  label: string;
  price: number;
  qty: number;
}

/** 픽업 주문의 영수증 필드. 시간은 한국 시간 "YYYY-MM-DDTHH:mm+09:00" */
export interface Pickup {
  store: string;
  at: string;
}

export type OrderQuote = Quote & { items: ReceiptItem[] };

const MAX_QTY = 999;

/**
 * 요청의 items([{ key, qty }])를 검사한다. 없는 SKU, 정수가 아니거나 1~999 밖인 수량, 같은 SKU 두 번은 400.
 * 재고 잠금 순서가 요청마다 같도록 SKU 키 순으로 정렬해 돌려준다(교착 방지).
 */
export function checkedItems(input: unknown): CheckedItem[] {
  if (!Array.isArray(input) || !input.length || input.length > skus.size)
    throw new BadRequestException("상품을 확인해 주세요.");
  const seen = new Set<string>();
  return (input as unknown[])
    .map((item) => {
      const key: unknown = (item as { key?: unknown } | null)?.key;
      const qty: unknown = (item as { qty?: unknown } | null)?.qty;
      const found = typeof key === "string" ? skus.get(key) : undefined;
      if (
        typeof key !== "string" ||
        !found ||
        typeof qty !== "number" ||
        !Number.isSafeInteger(qty) ||
        qty < 1 ||
        qty > MAX_QTY ||
        seen.has(key)
      )
        throw new BadRequestException("옵션과 수량을 확인해 주세요.");
      seen.add(key);
      return { ...found, key, qty };
    })
    .sort((a, b) => a.key.localeCompare(b.key));
}

/** 서버가 다시 계산한 금액과 영수증 품목. 픽업 주문이면 배송비 0 */
export function orderQuote(items: CheckedItem[], pickup = false): OrderQuote {
  return {
    ...quote(items, { pickup }),
    items: items.map(({ product, variant, key, qty }) => ({
      key,
      name: product.name,
      label: variant.label,
      price: variant.price,
      qty,
    })),
  };
}
