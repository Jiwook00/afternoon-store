import { randomInt, randomUUID } from "node:crypto";
import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { Db } from "../db/db";
import { checkShopSession } from "../session/shop-session";
import { digest, tokenHash } from "./admin-cookie";

export type AdminRole = "MD" | "CS";
export const ADMIN_ROLES: readonly AdminRole[] = ["MD", "CS"];

/** 인증된 관리자. workspace는 체험 세션 UUID의 해시다 */
export interface AdminIdentity {
  role: AdminRole;
  workspace: string;
}

/** 샘플 인증함 코드 유효시간(분)과 업무 세션 유효시간(분) */
const CODE_MINUTES = 3;
const SESSION_MINUTES = 30;

export const CODE_SECONDS = CODE_MINUTES * 60;
export const SESSION_SECONDS = SESSION_MINUTES * 60;

@Injectable()
export class AdminAuthService {
  constructor(private readonly db: Db) {}

  /**
   * 코드 발급. 직전에 쓰던 인증 쿠키와 만료된 행을 지우고 새 토큰·6자리 코드를 만든다.
   * 코드는 샘플 인증함(`inbox`)으로만 읽는다.
   */
  async login(
    previousCookie: string | undefined,
    session: string,
    role: AdminRole,
  ): Promise<{ token: string }> {
    const token = randomUUID();
    const code = String(randomInt(1000000)).padStart(6, "0");
    await this.db.transaction(async (tx) => {
      await tx.query(
        "DELETE FROM admin_sessions WHERE token=$1 OR expires<=now()",
        [tokenHash(previousCookie)],
      );
      await tx.query(
        `INSERT INTO admin_sessions(token,role,code,workspace,expires)
         VALUES($1,$2,$3,$4,now()+make_interval(mins => $5))`,
        [digest(token), role, code, digest(session), CODE_MINUTES],
      );
    });
    return { token };
  }

  /** 이 쿠키·체험 공간에서 발급된 아직 쓰지 않은 코드 */
  async inbox(
    cookie: string | undefined,
    session: string,
  ): Promise<{ code: string }> {
    const result = await this.db.query<{ code: string }>(
      `SELECT code FROM admin_sessions
       WHERE token=$1 AND code IS NOT NULL AND expires>now() AND workspace=$2`,
      [tokenHash(cookie), digest(session)],
    );
    const row = result.rows[0];
    if (!row) throw new UnauthorizedException("새 인증 코드를 발급해 주세요.");
    return row;
  }

  /**
   * 코드 검증·코드 소모·토큰 교체를 한 번의 조건부 UPDATE로 한다.
   * 같은 코드를 동시에 보내도 한 요청만 행을 얻고, 나머지는 바뀐 토큰 때문에 조건에서 빠진다.
   */
  async verify(
    cookie: string | undefined,
    session: string,
    code: string,
  ): Promise<{ role: AdminRole; token: string }> {
    const token = randomUUID();
    const result = await this.db.query<{ role: AdminRole }>(
      `UPDATE admin_sessions
       SET token=$3, code=NULL, expires=now()+make_interval(mins => $5)
       WHERE token=$1 AND code=$2 AND expires>now() AND workspace=$4
       RETURNING role`,
      [
        tokenHash(cookie),
        code,
        digest(token),
        digest(session),
        SESSION_MINUTES,
      ],
    );
    const row = result.rows[0];
    if (!row)
      throw new UnauthorizedException("코드와 유효시간을 확인해 주세요.");
    return { role: row.role, token };
  }

  /** 업무 세션 폐기. 쿠키가 없거나 이미 지워졌어도 성공이다 */
  async logout(cookie: string | undefined): Promise<void> {
    await this.db.query("DELETE FROM admin_sessions WHERE token=$1", [
      tokenHash(cookie),
    ]);
  }

  /**
   * 요청을 보낸 관리자. 쿠키가 인증을 마친 업무 세션이고 같은 체험 공간이어야 한다(401).
   * `required`가 있으면 역할도 맞아야 한다(403). 요청에 담긴 역할 값은 보지 않는다.
   */
  async authenticate(
    cookie: string | undefined,
    sessionHeader: unknown,
    required?: AdminRole,
  ): Promise<AdminIdentity> {
    const session = checkShopSession(sessionHeader);
    const result = await this.db.query<AdminIdentity>(
      `SELECT role,workspace FROM admin_sessions
       WHERE token=$1 AND code IS NULL AND expires>now()`,
      [tokenHash(cookie)],
    );
    const row = result.rows[0];
    if (!row || row.workspace !== digest(session))
      throw new UnauthorizedException("이 체험 공간에서 다시 인증해 주세요.");
    if (required && row.role !== required)
      throw new ForbiddenException("이 계정에 허용되지 않은 업무입니다.");
    return row;
  }
}
