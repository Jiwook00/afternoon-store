import { Controller, Get, UseGuards } from "@nestjs/common";
import { CleanupService } from "./cleanup.service";
import { CronGuard } from "./cron.guard";

@Controller("internal")
export class CleanupController {
  constructor(private readonly cleanup: CleanupService) {}

  /** Vercel 크론은 GET으로 부른다. 지우는 경로라 `CRON_SECRET` 없이는 아무도 못 부른다 */
  @Get("cleanup")
  @UseGuards(CronGuard)
  run() {
    return this.cleanup.run();
  }
}
