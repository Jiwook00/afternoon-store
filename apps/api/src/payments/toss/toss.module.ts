import { Module } from "@nestjs/common";
import { TossConfirmService } from "./toss-confirm.service";
import { TossClient } from "./toss.client";
import { TOSS_CONFIG, tossConfigFromEnv } from "./toss.config";
import { TossController } from "./toss.controller";

@Module({
  controllers: [TossController],
  providers: [
    { provide: TOSS_CONFIG, useFactory: () => tossConfigFromEnv() },
    TossClient,
    TossConfirmService,
  ],
  exports: [TOSS_CONFIG],
})
export class TossModule {}
