import { skus, type Pickup, type ReceiptItem } from "../shop/catalog";

/** `shop_orders` 한 행 */
export interface OrderRow {
  id: string;
  stage: string;
  tracking: string | null;
  created: Date;
  inquiry: string | null;
  inquiry_closed: boolean;
  refund: { amount: number; items: ReceiptItem[] } | null;
  receipt: {
    recipient?: string;
    address: string;
    method?: string;
    total: number;
    giftBag?: boolean;
    items: ReceiptItem[];
    /** 매장 픽업 주문만 있다. 없으면 배송 주문 */
    pickup?: Pickup;
  };
}

/** 픽업 주문이면 매장에서 받는다(출고 대기가 아니라 픽업 준비로 센다) */
export function isPickup(order: Pick<OrderRow, "receipt">): boolean {
  return order.receipt.pickup !== undefined;
}

/** 냉장 상품이 하나라도 있으면 냉장 포장 대상이다. 분류는 주문의 SKU를 카탈로그와 대조한다 */
export function isCold(order: Pick<OrderRow, "receipt">): boolean {
  return order.receipt.items.some(
    ({ key }) => skus.get(key)?.product.temp === "냉장",
  );
}

/** 김하늘 → 김*늘. 두 글자 이름도 가운데에 하나는 가린다 */
export function maskRecipient(name: string): string {
  return (
    name.charAt(0) + "*".repeat(Math.max(1, name.length - 2)) + name.slice(-1)
  );
}

export const MASKED_ADDRESS = "상세 주소 가려짐";

/**
 * 관리자 목록·상세에 내보내는 주문. 수령인과 주소는 항상 가려서 내보내고,
 * 원문은 열람 사유를 기록한 응답(`POST orders/:id/address`)에서만 나간다.
 */
export function adminOrder(row: OrderRow) {
  return {
    id: row.id,
    stage: row.stage,
    tracking: row.tracking,
    created: row.created,
    inquiry: row.inquiry,
    closed: row.inquiry_closed,
    refund:
      row.refund ??
      (row.stage === "취소완료"
        ? { amount: row.receipt.total, items: row.receipt.items }
        : null),
    recipient: maskRecipient(row.receipt.recipient ?? "샘플고객"),
    address: MASKED_ADDRESS,
    method: row.receipt.method ?? "virtual",
    total: row.receipt.total,
    items: row.receipt.items,
    cold: isCold(row),
    giftBag: row.receipt.giftBag === true,
  };
}
