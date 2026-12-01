import {
  type CanActivate,
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from "@nestjs/common";
import type { Request } from "express";
import { Db } from "../db/db";

/** 한 접속자의 쓰기 요청(POST) 한도. 토스 테스트 API 한도(분당 100건)보다 낮게 둔다 */
export const RATE_LIMIT_PER_MINUTE = 90;
export const RATE_LIMIT_MESSAGE =
  "요청이 많습니다. 잠시 뒤 다시 시도해 주세요.";

/**
 * 접속자 키. Vercel은 `x-vercel-forwarded-for`를 실제 접속자 IP로 덮어쓰므로(요청이 보낸 값은 버려진다) 그 값을 쓴다.
 * Express의 `trust proxy`·`req.ip`는 Vercel 안에서 127.0.0.1이라 쓰지 않는다. 헤더가 없으면(로컬) 연결 주소.
 */
export function clientKey(req: Request): string {
  const forwarded = req.headers["x-vercel-forwarded-for"];
  const value = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return value?.split(",")[0]?.trim() || req.socket.remoteAddress || "unknown";
}

/**
 * 쓰기 요청을 접속자·분 단위로 센다(A11). 함수 인스턴스끼리 메모리를 나누지 않으므로 Postgres 카운터 한 행을 올린다.
 * 읽기(GET)는 화면이 자주 부르므로 세지 않는다.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(private readonly db: Db) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    if (req.method !== "POST") return true;
    const key = clientKey(req);
    const { rows } = await this.db.query<{ hits: number }>(
      `INSERT INTO rate_limits(key, window_start, hits) VALUES($1, date_trunc('minute', now()), 1)
       ON CONFLICT (key, window_start) DO UPDATE SET hits = rate_limits.hits + 1
       RETURNING hits`,
      [key],
    );
    const hits = rows[0]?.hits ?? 0;
    // 이번 분의 첫 요청이면 같은 키의 지난 창을 지운다(키마다 행이 쌓이지 않게)
    if (hits === 1)
      await this.db.query(
        "DELETE FROM rate_limits WHERE key=$1 AND window_start < date_trunc('minute', now())",
        [key],
      );
    if (hits > RATE_LIMIT_PER_MINUTE)
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          message: RATE_LIMIT_MESSAGE,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    return true;
  }
}
