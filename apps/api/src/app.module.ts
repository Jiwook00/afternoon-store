import { Module } from "@nestjs/common";
import { DbModule } from "./db/db.module";
import { HealthController } from "./health/health.controller";
import { RateLimitModule } from "./rate-limit/rate-limit.module";
import { ShopModule } from "./shop/shop.module";

@Module({
  imports: [DbModule, RateLimitModule, ShopModule],
  controllers: [HealthController],
})
export class AppModule {}
