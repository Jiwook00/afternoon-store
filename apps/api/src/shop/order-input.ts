import { BadRequestException } from "@nestjs/common";
import {
  addresses,
  canPickup,
  deliveryNotes,
  pickupSlots,
  store,
} from "@afternoon/catalog";
import { UUID } from "../session/shop-session";
import { checkedItems, type CheckedItem, type Pickup } from "./catalog";

export interface OrderInput {
  /** 화면이 만든 주문번호. 같은 번호로 다시 보내면 같은 주문으로 본다 */
  id: string;
  /** 배송 주문이면 샘플 배송지·메모, 픽업 주문이면 매장과 픽업 시간 */
  receive: { address: string; note: string } | { pickup: Pickup };
  /** 승인 후 주문 반영 실패를 재현한다(관리자 복구 체험) */
  simulateFailure: boolean;
  /** 선물 상품이 있을 때만 의미가 있다 */
  giftBag: boolean;
  items: CheckedItem[];
  method: "virtual" | "toss";
  /** 토스 결제는 화면이 본 금액을 보내고, 서버 금액과 다르면 409 */
  amount: unknown;
}

/**
 * POST /api/shop/orders 본문. `pickup`이 있으면 매장 픽업 주문이고 배송지·메모는 받지 않는다.
 * 없으면 배송 주문이고 배송지·메모는 샘플 목록에 있는 값만 받는다.
 * `now`는 픽업 시간 검사에 쓰는 서버 시각이다.
 */
export function parseOrderInput(input: unknown, now: Date): OrderInput {
  const body = (
    typeof input === "object" && input !== null ? input : {}
  ) as Record<string, unknown>;
  const { id, address, note, simulateFailure } = body;
  const pickup = body.pickup !== undefined && body.pickup !== null;
  if (
    typeof id !== "string" ||
    !UUID.test(id) ||
    typeof simulateFailure !== "boolean" ||
    (!pickup &&
      (typeof address !== "string" ||
        !addresses.includes(address) ||
        typeof note !== "string" ||
        !deliveryNotes.includes(note)))
  )
    throw new BadRequestException("샘플 배송 정보를 선택해 주세요.");
  const items = checkedItems(body.items);
  return {
    id,
    receive: pickup
      ? { pickup: pickupOf(body.pickup, items, now) }
      : { address: address as string, note: note as string },
    simulateFailure,
    giftBag: body.giftBag === true && items.some(({ product }) => product.gift),
    items,
    method: body.method === "toss" ? "toss" : "virtual",
    amount: body.amount,
  };
}

/**
 * 픽업 정보({ store, at })를 검사한다. 매장에서 받을 수 없는 상품이 섞였거나(결정 022),
 * 픽업 시간이 지금 고를 수 있는 시간 목록(`pickupSlots`)에 없으면 400.
 */
function pickupOf(value: unknown, items: CheckedItem[], now: Date): Pickup {
  const { store: storeId, at } = (
    typeof value === "object" && value !== null ? value : {}
  ) as Record<string, unknown>;
  const found = typeof storeId === "string" ? store(storeId) : undefined;
  if (!found) throw new BadRequestException("픽업할 매장을 확인해 주세요.");
  const unavailable = items.filter(({ product }) => !canPickup(found, product));
  if (unavailable.length)
    throw new BadRequestException({
      statusCode: 400,
      code: "PICKUP_UNAVAILABLE",
      message:
        "매장에서 받을 수 없는 상품이 있습니다: " +
        [...new Set(unavailable.map(({ product }) => product.name))].join(", "),
    });
  if (typeof at !== "string" || !pickupSlots(found, now).includes(at))
    throw new BadRequestException({
      statusCode: 400,
      code: "PICKUP_TIME",
      message: "고를 수 없는 픽업 시간입니다. 픽업 시간을 다시 골라 주세요.",
    });
  return { store: found.id, at };
}
