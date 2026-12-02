import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import type { App } from "supertest/types";
import { randomIp } from "./app";

export type Role = "MD" | "CS";

interface CallOptions {
  session: string;
  ip: string;
  cookie?: string;
  /** false면 `x-admin-demo` 헤더를 빼고 보낸다 */
  demo?: boolean;
  body?: object;
}

/** 쿠키·세션·접속자 IP를 직접 정해 관리자 API를 부른다 */
export function adminCall(
  app: INestApplication<App>,
  method: "get" | "post",
  path: string,
  { session, ip, cookie, demo = true, body }: CallOptions,
) {
  const agent = request(app.getHttpServer());
  const url = "/api/admin/" + path;
  const req = (method === "get" ? agent.get(url) : agent.post(url))
    .set("x-shop-session", session)
    .set("x-vercel-forwarded-for", ip);
  if (cookie) void req.set("cookie", cookie);
  if (method === "post") {
    if (demo) void req.set("x-admin-demo", "1");
    void req.send(body ?? {});
  }
  return req;
}

/** `Set-Cookie` 한 줄에서 `이름=값`만 꺼낸다 */
export function cookieOf(res: request.Response): string {
  const header = res.headers["set-cookie"] as unknown as string[] | undefined;
  const first = header?.[0];
  if (!first) throw new Error("Set-Cookie가 없다");
  return first.split(";")[0] ?? "";
}

export interface AdminClient {
  role: Role;
  session: string;
  ip: string;
  cookie: string;
  get(path: string): request.Test;
  post(path: string, body?: object): request.Test;
}

/** 로그인 → 샘플 인증함 코드 → 코드 입력까지 마친 관리자. 업무 API를 바로 부를 수 있다 */
export async function openAdmin(
  app: INestApplication<App>,
  role: Role,
  {
    session = randomUUID(),
    ip = randomIp(),
  }: { session?: string; ip?: string } = {},
): Promise<AdminClient> {
  const login = await adminCall(app, "post", "login", {
    session,
    ip,
    body: { role },
  }).expect(201);
  const pending = cookieOf(login);
  const inbox = await adminCall(app, "get", "inbox", {
    session,
    ip,
    cookie: pending,
  }).expect(200);
  const verify = await adminCall(app, "post", "verify", {
    session,
    ip,
    cookie: pending,
    body: { code: (inbox.body as { code: string }).code },
  }).expect(201);
  const cookie = cookieOf(verify);
  return {
    role,
    session,
    ip,
    cookie,
    get: (path) => adminCall(app, "get", path, { session, ip, cookie }),
    post: (path, body) =>
      adminCall(app, "post", path, { session, ip, cookie, body }),
  };
}
