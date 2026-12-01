import { Module } from "@nestjs/common";
import { DbModule } from "./db/db.module";
import { HealthController } from "./health/health.controller";
import { ProbeController } from "./probe/probe.controller";

@Module({
  imports: [DbModule],
  // ProbeController는 M1 실측용 임시 경로다(M3 전에 지운다)
  controllers: [HealthController, ProbeController],
})
export class AppModule {}
