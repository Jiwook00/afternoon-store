import { createHash } from "node:crypto";
import type { Response } from "express";

export const ADMIN_COOKIE = "afternoon_admin";

/** DB에는 토큰·체험 공간을 해시로만 둔다 */
export function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** `cookie` 헤더에서 관리자 토큰을 꺼내 해시한다. 없으면 빈 값의 해시(어떤 행과도 맞지 않는다) */
export function tokenHash(cookieHeader: string | undefined): string {
  const part = (cookieHeader ?? "")
    .split(";")
    .map((item) => item.trim())
    .find((item) => item.startsWith(ADMIN_COOKIE + "="));
  return digest(part?.slice(ADMIN_COOKIE.length + 1) ?? "");
}

/** 관리자 API 경로에서만 보내는 쿠키. 운영(HTTPS)에서는 Secure가 붙는다 */
export function setAdminCookie(
  res: Response,
  token: string,
  seconds: number,
): void {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader(
    "Set-Cookie",
    `${ADMIN_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/api/admin; Max-Age=${seconds}${secure}`,
  );
}
