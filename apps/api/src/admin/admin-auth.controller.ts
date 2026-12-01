import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Post,
  Res,
} from "@nestjs/common";
import type { Response } from "express";
import { ShopSession } from "../session/shop-session";
import { setAdminCookie } from "./admin-cookie";
import {
  ADMIN_ROLES,
  AdminAuthService,
  CODE_SECONDS,
  SESSION_SECONDS,
  type AdminRole,
} from "./admin-auth.service";
import { Admin, type AdminIdentity, UseAdmin } from "./admin.decorators";

/** 계정 선택 → 샘플 인증함의 6자리 코드 입력 → 업무 세션 */
@Controller("admin")
export class AdminAuthController {
  constructor(private readonly auth: AdminAuthService) {}

  @Post("login")
  async login(
    @Body() body: unknown,
    @Headers("cookie") cookie: string | undefined,
    @ShopSession() session: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const role = (body as { role?: unknown } | null)?.role;
    if (!ADMIN_ROLES.includes(role as AdminRole))
      throw new BadRequestException("체험 계정을 선택해 주세요.");
    const { token } = await this.auth.login(cookie, session, role as AdminRole);
    setAdminCookie(res, token, CODE_SECONDS);
    return { role };
  }

  @Get("inbox")
  inbox(
    @Headers("cookie") cookie: string | undefined,
    @ShopSession() session: string,
  ) {
    return this.auth.inbox(cookie, session);
  }

  @Post("verify")
  async verify(
    @Body() body: unknown,
    @Headers("cookie") cookie: string | undefined,
    @ShopSession() session: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const code = (body as { code?: unknown } | null)?.code;
    if (typeof code !== "string" || !/^\d{6}$/.test(code))
      throw new BadRequestException("인증 코드 여섯 자리를 입력해 주세요.");
    const { role, token } = await this.auth.verify(cookie, session, code);
    setAdminCookie(res, token, SESSION_SECONDS);
    return { role };
  }

  @Get("session")
  @UseAdmin()
  identity(@Admin() admin: AdminIdentity) {
    return { role: admin.role };
  }

  @Post("logout")
  async logout(
    @Headers("cookie") cookie: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.auth.logout(cookie);
    setAdminCookie(res, "", 0);
    return { ok: true };
  }
}
