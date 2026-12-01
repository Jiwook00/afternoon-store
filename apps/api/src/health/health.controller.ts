import {
  Controller,
  Get,
  Header,
  Inject,
  ServiceUnavailableException,
} from "@nestjs/common";
import type { Pool } from "pg";
import { PG_POOL } from "../db/pool";

interface Health {
  ok: boolean;
  db: { ok: boolean; ms?: number };
  region: string;
  commit: string;
}

/** H1. 배포가 살아 있고 DB에 닿는지, 어느 지역·커밋인지 보여 준다 */
@Controller("health")
export class HealthController {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async check(): Promise<Health> {
    const meta = {
      region: process.env.VERCEL_REGION ?? "local",
      commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "local",
    };
    const started = performance.now();
    try {
      await this.pool.query("select 1");
    } catch {
      throw new ServiceUnavailableException({
        ok: false,
        db: { ok: false },
        ...meta,
      } satisfies Health);
    }
    const ms = Math.round((performance.now() - started) * 10) / 10;
    return { ok: true, db: { ok: true, ms }, ...meta };
  }
}
