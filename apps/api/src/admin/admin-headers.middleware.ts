import {
  ForbiddenException,
  Injectable,
  type NestMiddleware,
} from "@nestjs/common";
import type { NextFunction, Request, Response } from "express";

/**
 * /api/admin 전체: 응답을 캐시하지 않고, POST는 `x-admin-demo: 1`이 있어야 한다.
 * 다른 사이트의 폼이 보낸 쓰기 요청이 쿠키만 믿고 통과하지 못하게 하는 한 겹이다.
 */
@Injectable()
export class AdminHeadersMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    res.setHeader("Cache-Control", "no-store");
    if (req.method === "POST" && req.headers["x-admin-demo"] !== "1")
      throw new ForbiddenException("관리자 화면에서 보낸 요청이 아닙니다.");
    next();
  }
}
