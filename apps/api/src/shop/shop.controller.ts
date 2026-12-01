import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
} from "@nestjs/common";
import { ShopSession } from "../session/shop-session";
import { ShopService } from "./shop.service";

@Controller("shop")
export class ShopController {
  constructor(private readonly shop: ShopService) {}

  /** scope가 orders면 고객 주문 내역을 함께 준다 */
  @Get("view/:scope")
  view(@ShopSession() session: string, @Param("scope") scope: string) {
    return this.shop.view(session, scope === "orders");
  }

  /** 가상 결제 주문 */
  @Post("orders")
  createOrder(@ShopSession() session: string, @Body() body: unknown) {
    return this.shop.createOrder(session, body);
  }

  /** 고객 취소. 결제완료 주문만, 재고 복구는 한 번 */
  @Post("orders/:id/cancel")
  cancel(
    @ShopSession() session: string,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.shop.changeOrder(session, id, "cancel", {}, true);
  }

  @Get("merch")
  merch(@ShopSession() session: string) {
    return this.shop.merch(session);
  }
}
