import { Module } from "@nestjs/common";
import { DbModule } from "./db/db.module";
import { HealthController } from "./health/health.controller";
import { ProbeController } from "./probe/probe.controller";
import { RateLimitModule } from "./rate-limit/rate-limit.module";
import { ShopModule } from "./shop/shop.module";

@Module({
  imports: [DbModule, RateLimitModule, ShopModule],
  // ProbeController는 배포 실측용 임시 경로다(관리자 인증을 만들기 전에 지운다)
  controllers: [HealthController, ProbeController],
})
export class AppModule {}
