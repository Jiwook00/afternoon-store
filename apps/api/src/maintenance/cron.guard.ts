import { timingSafeEqual } from "node:crypto";
import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import type { Request } from "express";

/**
 * `Authorization: Bearer $CRON_SECRET`이 맞아야 통과한다. Vercel 크론은 `CRON_SECRET`이 있으면 이 헤더를 붙여 부른다.
 * 시크릿이 설정되지 않은 환경은 닫아 둔다(503): 비어 있는 값이 "누구나"가 되지 않게 한다.
 */
@Injectable()
export class CronGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const secret = process.env.CRON_SECRET;
    if (!secret)
      throw new ServiceUnavailableException("정리 작업이 설정되지 않았습니다.");
    const header = context.switchToHttp().getRequest<Request>()
      .headers.authorization;
    const expected = Buffer.from("Bearer " + secret);
    const actual = Buffer.from(header ?? "");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected))
      throw new UnauthorizedException();
    return true;
  }
}
