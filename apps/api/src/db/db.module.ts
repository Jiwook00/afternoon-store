import {
  Global,
  Inject,
  Module,
  type OnApplicationShutdown,
} from "@nestjs/common";
import type { Pool } from "pg";
import { createPool, PG_POOL } from "./pool";

@Global()
@Module({
  providers: [{ provide: PG_POOL, useFactory: () => createPool() }],
  exports: [PG_POOL],
})
export class DbModule implements OnApplicationShutdown {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}
