import {
  BadRequestException,
  createParamDecorator,
  type ExecutionContext,
} from "@nestjs/common";
import type { Request } from "express";

export const UUID = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;

/** 체험 세션 UUID. 상점 데이터(재고·판매 상태·주문·편성)는 모두 이 값으로 나뉜다 */
export function checkShopSession(value: unknown): string {
  if (typeof value !== "string" || !UUID.test(value))
    throw new BadRequestException("체험 세션을 확인해 주세요.");
  return value;
}

/** `x-shop-session` 헤더를 검사해 넘긴다. UUID가 아니면 400 */
export const ShopSession = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): string =>
    checkShopSession(
      ctx.switchToHttp().getRequest<Request>().headers["x-shop-session"],
    ),
);
