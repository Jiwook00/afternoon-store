import {
  Global,
  Inject,
  Module,
  type OnApplicationShutdown,
} from "@nestjs/common";
import type { Pool } from "pg";
import { Db } from "./db";
import { createPool, PG_POOL } from "./pool";

@Global()
@Module({
  providers: [{ provide: PG_POOL, useFactory: () => createPool() }, Db],
  exports: [PG_POOL, Db],
})
export class DbModule implements OnApplicationShutdown {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}
