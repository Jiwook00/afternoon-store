import { Body, Controller, Get, Post } from "@nestjs/common";
import { ShopSession } from "../session/shop-session";
import { Role, UseAdmin } from "./admin.decorators";
import { MdService } from "./md.service";

/** MD 업무. 인증·MD 역할·같은 체험 공간이 모두 맞아야 한다 */
@Controller("admin")
@UseAdmin()
@Role("MD")
export class MdController {
  constructor(private readonly md: MdService) {}

  @Get("inventory")
  inventory(@ShopSession() session: string) {
    return this.md.inventory(session);
  }

  @Post("inventory")
  saveInventory(@ShopSession() session: string, @Body() body: unknown) {
    return this.md.saveStock(session, body);
  }

  @Post("sale")
  saveSale(@ShopSession() session: string, @Body() body: unknown) {
    return this.md.saveSale(session, body);
  }
}
