import { Module } from "@nestjs/common";
import { CleanupController } from "./cleanup.controller";
import { CleanupService } from "./cleanup.service";
import { CronGuard } from "./cron.guard";

/** 크론이 부르는 정리 작업 */
@Module({
  controllers: [CleanupController],
  providers: [CleanupService, CronGuard],
})
export class MaintenanceModule {}
