import { randomUUID } from "node:crypto";
import {
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  NotFoundException,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import type { Request, Response } from "express";
import type { Pool } from "pg";
import { PG_POOL } from "../db/pool";

// 배포 실측용 임시 경로(docs/deploy.md). PROBES_ENABLED=1인 배포에서만 열린다.
// 관리자 인증을 만들기 전에 이 폴더를 지운다.
function ensureEnabled(): void {
  if (process.env.PROBES_ENABLED !== "1") throw new NotFoundException();
}

const COOKIE = "probe_admin";

@Controller()
export class ProbeController {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  /** 프록시를 거친 Set-Cookie가 관리자 쿠키와 같은 속성으로 붙는지 */
  @Post("admin/_probe/login")
  @HttpCode(201)
  @Header("Cache-Control", "no-store")
  login(@Res({ passthrough: true }) res: Response): { set: true } {
    ensureEnabled();
    res.cookie(COOKIE, randomUUID(), {
      httpOnly: true,
      sameSite: "strict",
      secure: true,
      path: "/api/admin",
      maxAge: 10 * 60 * 1000,
    });
    return { set: true };
  }

  /** 다음 요청에 쿠키가 실려 오는지 */
  @Get("admin/_probe/me")
  @Header("Cache-Control", "no-store")
  me(@Req() req: Request): { cookie: boolean } {
    ensureEnabled();
    const header = req.headers.cookie ?? "";
    return {
      cookie: header
        .split(";")
        .some((part) => part.trim().startsWith(`${COOKIE}=`)),
    };
  }

  /** 프록시 뒤에서 접속자 IP가 어느 헤더에 오는지 */
  @Get("_probe/ip")
  @Header("Cache-Control", "no-store")
  ip(@Req() req: Request): Record<string, string | undefined> {
    ensureEnabled();
    const pick = (name: string): string | undefined => {
      const value = req.headers[name];
      return Array.isArray(value) ? value.join(", ") : value;
    };
    return {
      "x-forwarded-for": pick("x-forwarded-for"),
      "x-real-ip": pick("x-real-ip"),
      "x-vercel-forwarded-for": pick("x-vercel-forwarded-for"),
      "x-forwarded-host": pick("x-forwarded-host"),
      "x-vercel-id": pick("x-vercel-id"),
      remoteAddress: req.socket.remoteAddress,
    };
  }

  /** 프록시가 긴 응답(토스 최악 경로 약 95초)을 끊지 않는지 */
  @Get("_probe/wait")
  @Header("Cache-Control", "no-store")
  async wait(@Query("s") seconds?: string): Promise<{ waited: number }> {
    ensureEnabled();
    const s = Math.min(Math.max(Number(seconds) || 0, 0), 115);
    await new Promise((resolve) => setTimeout(resolve, s * 1000));
    return { waited: s };
  }

  /** 함수 → DB 왕복 시간: 연결 확보 1번 + select 1을 n번 */
  @Get("_probe/db")
  @Header("Cache-Control", "no-store")
  async db(
    @Query("n") count?: string,
  ): Promise<{ connectMs: number; queryMs: number[] }> {
    ensureEnabled();
    const n = Math.min(Math.max(Number(count) || 10, 1), 50);
    const round = (ms: number) => Math.round(ms * 10) / 10;
    let started = performance.now();
    const client = await this.pool.connect();
    const connectMs = round(performance.now() - started);
    const queryMs: number[] = [];
    try {
      for (let i = 0; i < n; i += 1) {
        started = performance.now();
        await client.query("select 1");
        queryMs.push(round(performance.now() - started));
      }
    } finally {
      client.release();
    }
    return { connectMs, queryMs };
  }
}
