import { Controller, Get, Param } from "@nestjs/common";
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

  @Get("merch")
  merch(@ShopSession() session: string) {
    return this.shop.merch(session);
  }
}
