import { Controller, Get, Module, Post } from "@nestjs/common";
import { AdminModule } from "../../src/admin/admin.module";
import { Admin, type AdminIdentity } from "../../src/admin/admin.decorators";
import { Role, UseAdmin } from "../../src/admin/admin.decorators";

/** 관리자 가드(인증·역할·체험 공간)만 확인하는 테스트 전용 경로. 실제 업무 경로는 각자의 테스트가 같은 규칙을 다시 본다 */
@Controller("admin/guard-check")
@UseAdmin()
class GuardCheckController {
  @Get("any")
  any(@Admin() admin: AdminIdentity) {
    return admin;
  }

  @Get("md")
  @Role("MD")
  md() {
    return { ok: true };
  }

  @Get("cs")
  @Role("CS")
  cs() {
    return { ok: true };
  }

  @Post("write")
  write() {
    return { ok: true };
  }
}

@Module({ imports: [AdminModule], controllers: [GuardCheckController] })
export class GuardFixtureModule {}
