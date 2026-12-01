import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
} from "@nestjs/common";
import { ShopSession } from "../session/shop-session";
import { Admin, type AdminIdentity, Role, UseAdmin } from "./admin.decorators";
import { CsService } from "./cs.service";

/** 할 일 숫자는 MD·CS 모두 본다 */
@Controller("admin")
@UseAdmin()
export class TasksController {
  constructor(private readonly cs: CsService) {}

  @Get("tasks")
  tasks(@ShopSession() session: string) {
    return this.cs.tasks(session);
  }
}

/** CS 업무. 인증·CS 역할·같은 체험 공간이 모두 맞아야 한다 */
@Controller("admin/orders")
@UseAdmin()
@Role("CS")
export class CsController {
  constructor(private readonly cs: CsService) {}

  @Get()
  orders(@ShopSession() session: string) {
    return this.cs.orders(session);
  }

  @Get(":id")
  order(
    @ShopSession() session: string,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.cs.order(session, id);
  }

  @Post(":id/action")
  action(
    @ShopSession() session: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.cs.changeOrder(session, id, body);
  }

  @Post(":id/resolve")
  resolve(
    @ShopSession() session: string,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.cs.resolveInquiry(session, id);
  }

  @Get(":id/audit")
  audit(
    @ShopSession() session: string,
    @Admin() admin: AdminIdentity,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.cs.audit(session, admin.workspace, id);
  }

  @Post(":id/address")
  address(
    @ShopSession() session: string,
    @Admin() admin: AdminIdentity,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: unknown,
  ) {
    return this.cs.revealAddress(session, admin, id, body);
  }
}
