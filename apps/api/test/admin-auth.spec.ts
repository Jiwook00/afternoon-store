import { randomUUID } from "node:crypto";
import { createHash } from "node:crypto";
import { adminCall, cookieOf, openAdmin } from "./support/admin";
import { randomIp, startApp, type TestApp } from "./support/app";
import { GuardFixtureModule } from "./support/guard-fixture";

let t: TestApp;
beforeAll(async () => {
  t = await startApp(undefined, [GuardFixtureModule]);
});
afterAll(async () => {
  await t.close();
});

const ROUTES = ["guard-check/any", "guard-check/md", "guard-check/cs"];

/** 로그인만 하고 코드는 아직 입력하지 않은 상태 */
async function pendingLogin(role: "MD" | "CS" = "MD") {
  const session = randomUUID();
  const ip = randomIp();
  const login = await adminCall(t.app, "post", "login", {
    session,
    ip,
    body: { role },
  });
  const cookie = cookieOf(login);
  const inbox = await adminCall(t.app, "get", "inbox", {
    session,
    ip,
    cookie,
  });
  return { session, ip, cookie, code: (inbox.body as { code: string }).code };
}

function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

describe("C1 비로그인", () => {
  it.each(ROUTES)("C1 쿠키 없이 %s는 401", async (route) => {
    await adminCall(t.app, "get", route, {
      session: randomUUID(),
      ip: randomIp(),
    }).expect(401);
  });

  it("C1 엉뚱한 쿠키도 401", async () => {
    await adminCall(t.app, "get", "guard-check/any", {
      session: randomUUID(),
      ip: randomIp(),
      cookie: "afternoon_admin=not-a-token",
    }).expect(401);
  });

  it("C1 체험 세션 헤더가 UUID가 아니면 400", async () => {
    await adminCall(t.app, "get", "guard-check/any", {
      session: "nope",
      ip: randomIp(),
    }).expect(400);
  });
});

describe("C2 코드 입력 전", () => {
  it.each(ROUTES)("C2 로그인만 한 쿠키로 %s는 401", async (route) => {
    const { session, ip, cookie } = await pendingLogin();
    await adminCall(t.app, "get", route, { session, ip, cookie }).expect(401);
    await adminCall(t.app, "get", "session", { session, ip, cookie }).expect(
      401,
    );
  });

  it("C2 로그인하지 않은 쿠키로는 인증함도 401", async () => {
    await adminCall(t.app, "get", "inbox", {
      session: randomUUID(),
      ip: randomIp(),
    }).expect(401);
  });

  it("C2 코드를 입력한 뒤에는 인증함이 닫힌다", async () => {
    const admin = await openAdmin(t.app, "MD");
    await admin.get("inbox").expect(401);
  });

  it("C2 계정을 고르지 않으면 로그인 400", async () => {
    await adminCall(t.app, "post", "login", {
      session: randomUUID(),
      ip: randomIp(),
      body: { role: "ADMIN" },
    }).expect(400);
  });
});

describe("C3 인증 코드", () => {
  it("C3 틀린 코드는 401, 여섯 자리 숫자가 아니면 400", async () => {
    const { session, ip, cookie, code } = await pendingLogin();
    const wrong = code === "000000" ? "000001" : "000000";
    await adminCall(t.app, "post", "verify", {
      session,
      ip,
      cookie,
      body: { code: wrong },
    }).expect(401);
    for (const bad of ["12345", "abcdef", 123456, undefined]) {
      await adminCall(t.app, "post", "verify", {
        session,
        ip,
        cookie,
        body: { code: bad },
      }).expect(400);
    }
    // 실패해도 맞는 코드는 여전히 통한다
    await adminCall(t.app, "post", "verify", {
      session,
      ip,
      cookie,
      body: { code },
    }).expect(201);
  });

  it("C3 맞는 코드를 동시에 두 번 입력하면 하나만 201", async () => {
    const { session, ip, cookie, code } = await pendingLogin();
    const results = await Promise.all(
      [0, 1].map(() =>
        adminCall(t.app, "post", "verify", {
          session,
          ip,
          cookie,
          body: { code },
        }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 401]);
  });

  it("C3 인증하면 역할을 돌려주고 session이 같은 역할을 알려 준다", async () => {
    for (const role of ["MD", "CS"] as const) {
      const admin = await openAdmin(t.app, role);
      const res = await admin.get("session").expect(200);
      expect(res.body).toEqual({ role });
    }
  });
});

describe("C4 코드 재사용·만료·로그아웃", () => {
  it("C4 쓴 코드를 다시 입력하면 401", async () => {
    const { session, ip, cookie, code } = await pendingLogin();
    const first = await adminCall(t.app, "post", "verify", {
      session,
      ip,
      cookie,
      body: { code },
    }).expect(201);
    // 인증 전 쿠키로도, 인증 뒤 쿠키로도 같은 코드는 통하지 않는다
    await adminCall(t.app, "post", "verify", {
      session,
      ip,
      cookie,
      body: { code },
    }).expect(401);
    await adminCall(t.app, "post", "verify", {
      session,
      ip,
      cookie: cookieOf(first),
      body: { code },
    }).expect(401);
  });

  it("C4 코드는 3분이 지나면 401", async () => {
    const { session, ip, cookie, code } = await pendingLogin();
    const token = cookie.split("=")[1] ?? "";
    await t.pool.query(
      "UPDATE admin_sessions SET expires=now()-interval '1 second' WHERE token=$1",
      [digest(token)],
    );
    await adminCall(t.app, "post", "verify", {
      session,
      ip,
      cookie,
      body: { code },
    }).expect(401);
  });

  it("C4 코드 유효시간은 3분, 업무 세션은 30분", async () => {
    const { cookie, session, ip, code } = await pendingLogin();
    const token = cookie.split("=")[1] ?? "";
    const pending = await t.pool.query<{ seconds: number }>(
      "SELECT extract(epoch FROM expires-now())::int AS seconds FROM admin_sessions WHERE token=$1",
      [digest(token)],
    );
    expect(pending.rows[0]?.seconds).toBeGreaterThan(170);
    expect(pending.rows[0]?.seconds).toBeLessThanOrEqual(180);
    const verified = await adminCall(t.app, "post", "verify", {
      session,
      ip,
      cookie,
      body: { code },
    }).expect(201);
    const active = await t.pool.query<{ seconds: number }>(
      "SELECT extract(epoch FROM expires-now())::int AS seconds FROM admin_sessions WHERE token=$1",
      [digest(cookieOf(verified).split("=")[1] ?? "")],
    );
    expect(active.rows[0]?.seconds).toBeGreaterThan(1790);
    expect(active.rows[0]?.seconds).toBeLessThanOrEqual(1800);
  });

  it("C4 업무 세션이 30분을 넘기면 401", async () => {
    const admin = await openAdmin(t.app, "MD");
    await admin.get("guard-check/any").expect(200);
    await t.pool.query(
      "UPDATE admin_sessions SET expires=now()-interval '1 second' WHERE token=$1",
      [digest(admin.cookie.split("=")[1] ?? "")],
    );
    await admin.get("guard-check/any").expect(401);
  });

  it("C4 로그아웃하면 서버에서도 폐기되고 쿠키가 지워진다", async () => {
    const admin = await openAdmin(t.app, "CS");
    const out = await admin.post("logout").expect(201);
    expect(out.headers["set-cookie"]).toEqual([
      expect.stringMatching(/^afternoon_admin=;.*Max-Age=0/),
    ]);
    await admin.get("guard-check/any").expect(401);
    await admin.get("session").expect(401);
    const rows = await t.pool.query(
      "SELECT 1 FROM admin_sessions WHERE token=$1",
      [digest(admin.cookie.split("=")[1] ?? "")],
    );
    expect(rows.rowCount).toBe(0);
  });

  it("C4 다시 로그인하면 앞서 쓰던 인증 쿠키는 쓸 수 없다(역할 전환)", async () => {
    const admin = await openAdmin(t.app, "MD");
    const relogin = await adminCall(t.app, "post", "login", {
      session: admin.session,
      ip: admin.ip,
      cookie: admin.cookie,
      body: { role: "CS" },
    }).expect(201);
    expect(cookieOf(relogin)).not.toBe(admin.cookie);
    await admin.get("guard-check/any").expect(401);
  });
});

describe("C5 역할", () => {
  it("C5 MD로 CS 업무, CS로 MD 업무는 403, 자기 업무는 200", async () => {
    const md = await openAdmin(t.app, "MD");
    const cs = await openAdmin(t.app, "CS");
    await md.get("guard-check/cs").expect(403);
    await cs.get("guard-check/md").expect(403);
    await md.get("guard-check/md").expect(200);
    await cs.get("guard-check/cs").expect(200);
    // 역할 제한이 없는 경로는 둘 다 된다
    await md.get("guard-check/any").expect(200);
    await cs.get("guard-check/any").expect(200);
  });

  it("C5 요청에 역할 값을 실어도 서버의 역할은 바뀌지 않는다", async () => {
    const md = await openAdmin(t.app, "MD");
    await md.post("guard-check/write", { role: "CS" }).expect(201);
    await adminCall(t.app, "get", "guard-check/cs", {
      session: md.session,
      ip: md.ip,
      cookie: md.cookie + "; role=CS",
    }).expect(403);
  });
});

describe("C6 x-admin-demo", () => {
  it("C6 헤더 없는 관리자 POST는 403(로그인·인증·로그아웃·업무 모두)", async () => {
    const md = await openAdmin(t.app, "MD");
    const base = { session: md.session, ip: md.ip, cookie: md.cookie };
    for (const path of ["login", "verify", "logout", "guard-check/write"])
      await adminCall(t.app, "post", path, {
        ...base,
        demo: false,
        body: { role: "MD", code: "000000" },
      }).expect(403);
    // 거절됐으므로 아무것도 바뀌지 않았다
    await md.get("guard-check/any").expect(200);
  });

  it("C6 GET에는 요구하지 않는다", async () => {
    const md = await openAdmin(t.app, "MD");
    await md.get("session").expect(200);
  });
});

describe("C7 체험 공간", () => {
  it("C7 다른 체험 공간 헤더로 같은 쿠키를 쓰면 401", async () => {
    const md = await openAdmin(t.app, "MD");
    const other = randomUUID();
    await adminCall(t.app, "get", "guard-check/any", {
      session: other,
      ip: md.ip,
      cookie: md.cookie,
    }).expect(401);
    await adminCall(t.app, "get", "session", {
      session: other,
      ip: md.ip,
      cookie: md.cookie,
    }).expect(401);
  });

  it("C7 코드 입력 전에도 다른 체험 공간에서는 인증함·코드 입력이 401", async () => {
    const { ip, cookie, code } = await pendingLogin();
    const other = randomUUID();
    await adminCall(t.app, "get", "inbox", {
      session: other,
      ip,
      cookie,
    }).expect(401);
    await adminCall(t.app, "post", "verify", {
      session: other,
      ip,
      cookie,
      body: { code },
    }).expect(401);
  });

  it("C7 인증된 체험 공간이 응답에 실린다", async () => {
    const md = await openAdmin(t.app, "MD");
    const res = await md.get("guard-check/any").expect(200);
    expect(res.body).toEqual({
      role: "MD",
      workspace: digest(md.session),
    });
  });
});

describe("C8 쿠키 속성", () => {
  const original = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = original;
  });

  async function loginCookieHeader(): Promise<string> {
    const res = await adminCall(t.app, "post", "login", {
      session: randomUUID(),
      ip: randomIp(),
      body: { role: "MD" },
    }).expect(201);
    return (res.headers["set-cookie"] as unknown as string[])[0] ?? "";
  }

  it("C8 HttpOnly, SameSite=Strict, Path=/api/admin, 로컬에서는 Secure 없음", async () => {
    const header = await loginCookieHeader();
    expect(header).toMatch(/^afternoon_admin=[0-9a-f-]{36};/);
    expect(header).toContain("HttpOnly");
    expect(header).toContain("SameSite=Strict");
    expect(header).toContain("Path=/api/admin");
    expect(header).toContain("Max-Age=180");
    expect(header).not.toContain("Secure");
  });

  it("C8 운영 설정에서는 Secure", async () => {
    process.env.NODE_ENV = "production";
    const header = await loginCookieHeader();
    expect(header).toContain("Secure");
    expect(header).toContain("HttpOnly");
  });

  it("C8 인증 뒤 쿠키는 30분", async () => {
    const { session, ip, cookie, code } = await pendingLogin();
    const res = await adminCall(t.app, "post", "verify", {
      session,
      ip,
      cookie,
      body: { code },
    }).expect(201);
    const header = (res.headers["set-cookie"] as unknown as string[])[0] ?? "";
    expect(header).toContain("Max-Age=1800");
    expect(header).toContain("Path=/api/admin");
  });

  it("C8 토큰은 해시로만 저장한다", async () => {
    const { cookie } = await pendingLogin();
    const token = cookie.split("=")[1] ?? "";
    const raw = await t.pool.query(
      "SELECT 1 FROM admin_sessions WHERE token=$1",
      [token],
    );
    expect(raw.rowCount).toBe(0);
    const hashed = await t.pool.query(
      "SELECT 1 FROM admin_sessions WHERE token=$1",
      [digest(token)],
    );
    expect(hashed.rowCount).toBe(1);
  });
});

describe("C9 캐시", () => {
  it("C9 관리자 응답은 성공·실패 모두 no-store", async () => {
    const md = await openAdmin(t.app, "MD");
    const base = { session: md.session, ip: md.ip };
    const responses = [
      await md.get("guard-check/any"),
      await md.get("guard-check/cs"),
      await adminCall(t.app, "get", "guard-check/any", base),
      await adminCall(t.app, "post", "login", { ...base, demo: false }),
      await adminCall(t.app, "post", "login", {
        ...base,
        body: { role: "MD" },
      }),
    ];
    expect(responses.map((r) => r.status)).toEqual([200, 403, 401, 403, 201]);
    for (const res of responses)
      expect(res.headers["cache-control"]).toBe("no-store");
  });
});
