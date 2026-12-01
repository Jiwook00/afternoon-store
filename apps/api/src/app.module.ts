import { Module } from "@nestjs/common";
import { AdminModule } from "./admin/admin.module";
import { DbModule } from "./db/db.module";
import { HealthController } from "./health/health.controller";
import { MaintenanceModule } from "./maintenance/maintenance.module";
import { RateLimitModule } from "./rate-limit/rate-limit.module";
import { ShopModule } from "./shop/shop.module";

@Module({
  imports: [
    DbModule,
    RateLimitModule,
    ShopModule,
    AdminModule,
    MaintenanceModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
