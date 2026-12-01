import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import type { App } from "supertest/types";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/configure";

// M1 실측용 임시 경로가 기본으로 닫혀 있고, 열면 관리자 쿠키와 같은 속성을 쓰는지
describe("M1 실측 경로", () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  afterEach(() => {
    delete process.env.PROBES_ENABLED;
  });

  it.each([
    ["post", "/api/admin/_probe/login"],
    ["get", "/api/admin/_probe/me"],
    ["get", "/api/_probe/ip"],
    ["get", "/api/_probe/wait?s=0"],
    ["get", "/api/_probe/db"],
  ] as const)("PROBES_ENABLED가 없으면 %s %s는 404", async (method, path) => {
    const res = await request(app.getHttpServer())[method](path);
    expect(res.status).toBe(404);
  });

  it("열면 쿠키가 HttpOnly·SameSite=Strict·Path=/api/admin·Secure", async () => {
    process.env.PROBES_ENABLED = "1";
    const res = await request(app.getHttpServer()).post(
      "/api/admin/_probe/login",
    );
    expect(res.status).toBe(201);
    const cookie = String(res.headers["set-cookie"]);
    expect(cookie).toMatch(/^probe_admin=[0-9a-f-]{36};/);
    expect(cookie).toContain("Path=/api/admin");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Strict");
  });
});
