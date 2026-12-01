import {
  applyDecorators,
  createParamDecorator,
  type ExecutionContext,
  SetMetadata,
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";
import type { AdminIdentity, AdminRole } from "./admin-auth.service";
import { ROLE_KEY } from "./admin-role";
import { AdminGuard } from "./admin.guard";

export type { AdminIdentity, AdminRole };

/** 이 경로(또는 컨트롤러)는 이 역할만. 붙이지 않으면 인증된 관리자면 누구나 */
export const Role = (role: AdminRole) => SetMetadata(ROLE_KEY, role);

/** 인증(쿠키 + 체험 공간)과 역할 검사를 건다. 관리자 업무 컨트롤러에는 반드시 붙인다 */
export const UseAdmin = () => applyDecorators(UseGuards(AdminGuard));

export interface AdminRequest extends Request {
  admin?: AdminIdentity;
}

/** 가드가 확인한 관리자(역할, 체험 공간 해시) */
export const Admin = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AdminIdentity => {
    const admin = ctx.switchToHttp().getRequest<AdminRequest>().admin;
    if (!admin) throw new Error("AdminGuard 없이 @Admin()을 썼다");
    return admin;
  },
);
