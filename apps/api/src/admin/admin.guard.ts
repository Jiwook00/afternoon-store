import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { AdminAuthService, type AdminRole } from "./admin-auth.service";
import { ROLE_KEY } from "./admin-role";
import type { AdminRequest } from "./admin.decorators";

/** 400(체험 세션) → 401(인증·체험 공간) → 403(역할) 순으로 거른다 */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(
    private readonly auth: AdminAuthService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AdminRequest>();
    const required = this.reflector.getAllAndOverride<AdminRole | undefined>(
      ROLE_KEY,
      [context.getHandler(), context.getClass()],
    );
    req.admin = await this.auth.authenticate(
      req.headers.cookie,
      req.headers["x-shop-session"],
      required,
    );
    return true;
  }
}
