import { BadRequestException } from "@nestjs/common";
import { addresses, deliveryNotes } from "@afternoon/catalog";
import { UUID } from "../session/shop-session";
import { checkedItems, type CheckedItem } from "./catalog";

export interface OrderInput {
  /** 화면이 만든 주문번호. 같은 번호로 다시 보내면 같은 주문으로 본다 */
  id: string;
  address: string;
  note: string;
  /** 승인 후 주문 반영 실패를 재현한다(관리자 복구 체험) */
  simulateFailure: boolean;
  /** 선물 상품이 있을 때만 의미가 있다 */
  giftBag: boolean;
  items: CheckedItem[];
  method: "virtual" | "toss";
  /** 토스 결제는 화면이 본 금액을 보내고, 서버 금액과 다르면 409 */
  amount: unknown;
}

/** POST /api/shop/orders 본문. 배송지·메모는 샘플 목록에 있는 값만 받는다 */
export function parseOrderInput(input: unknown): OrderInput {
  const body = (
    typeof input === "object" && input !== null ? input : {}
  ) as Record<string, unknown>;
  const { id, address, note, simulateFailure } = body;
  if (
    typeof id !== "string" ||
    !UUID.test(id) ||
    typeof address !== "string" ||
    !addresses.includes(address) ||
    typeof note !== "string" ||
    !deliveryNotes.includes(note) ||
    typeof simulateFailure !== "boolean"
  )
    throw new BadRequestException("샘플 배송 정보를 선택해 주세요.");
  const items = checkedItems(body.items);
  return {
    id,
    address,
    note,
    simulateFailure,
    giftBag: body.giftBag === true && items.some(({ product }) => product.gift),
    items,
    method: body.method === "toss" ? "toss" : "virtual",
    amount: body.amount,
  };
}
