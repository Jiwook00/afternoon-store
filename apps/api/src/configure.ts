import type { INestApplication } from "@nestjs/common";
import type { NextFunction, Request, Response } from "express";

/** 실행 환경(Vercel 함수·로컬·테스트)과 상관없이 같은 앱 설정을 쓴다 */
export function configureApp(app: INestApplication): void {
  // 브라우저에는 화면 주소의 /api/*로 보인다. API 프로젝트도 같은 경로를 쓴다
  app.setGlobalPrefix("api");
  // API 주소로 직접 들어와도 검색에 걸리지 않게 한다
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    next();
  });
}
