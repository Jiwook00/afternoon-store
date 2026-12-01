import { type MiddlewareConsumer, Module, RequestMethod } from "@nestjs/common";
import { ShopModule } from "../shop/shop.module";
import { AdminAuthController } from "./admin-auth.controller";
import { AdminAuthService } from "./admin-auth.service";
import { AdminHeadersMiddleware } from "./admin-headers.middleware";
import { AdminGuard } from "./admin.guard";
import { CsController, TasksController } from "./cs.controller";
import { CsService } from "./cs.service";
import { MerchController } from "./merch.controller";
import { MerchService } from "./merch.service";
import { MdController } from "./md.controller";
import { MdService } from "./md.service";

/** 역할별 관리자(MD·CS). 인증과 가드를 제공하고, 업무 컨트롤러가 `@UseAdmin()`으로 쓴다 */
@Module({
  imports: [ShopModule],
  controllers: [
    AdminAuthController,
    MdController,
    TasksController,
    CsController,
    MerchController,
  ],
  providers: [AdminAuthService, AdminGuard, MdService, CsService, MerchService],
  exports: [AdminAuthService, AdminGuard],
})
export class AdminModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(AdminHeadersMiddleware)
      .forRoutes({ path: "admin/*path", method: RequestMethod.ALL });
  }
}
