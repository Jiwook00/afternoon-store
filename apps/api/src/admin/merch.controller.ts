import { Body, Controller, Get, Post } from "@nestjs/common";
import { ShopSession } from "../session/shop-session";
import { Admin, type AdminIdentity, Role, UseAdmin } from "./admin.decorators";
import { MerchService } from "./merch.service";

/** MD 편성. 상점이 읽는 편성(`GET shop/merch`)을 바꾸고 기록을 남긴다 */
@Controller("admin/merch")
@UseAdmin()
@Role("MD")
export class MerchController {
  constructor(private readonly merch: MerchService) {}

  @Post()
  save(
    @ShopSession() session: string,
    @Admin() admin: AdminIdentity,
    @Body() body: unknown,
  ) {
    return this.merch.save(session, admin.role, body);
  }

  /** 되돌리기도 POST다. 관리자 쓰기 요청은 모두 `x-admin-demo` 검사를 지나게 한다 */
  @Post("reset")
  reset(
    @ShopSession() session: string,
    @Admin() admin: AdminIdentity,
    @Body() body: unknown,
  ) {
    return this.merch.reset(session, admin.role, body);
  }

  @Get("log")
  log(@ShopSession() session: string) {
    return this.merch.log(session);
  }
}
