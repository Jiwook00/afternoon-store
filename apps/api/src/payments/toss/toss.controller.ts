import { Body, Controller, Post } from "@nestjs/common";
import { ShopSession } from "../../session/shop-session";
import { TossConfirmService } from "./toss-confirm.service";

@Controller("shop/toss")
export class TossController {
  constructor(private readonly confirmer: TossConfirmService) {}

  /** 결제창 복귀: { orderId, paymentKey, amount } */
  @Post("confirm")
  confirm(@ShopSession() session: string, @Body() body: unknown) {
    return this.confirmer.confirm(session, body);
  }
}
