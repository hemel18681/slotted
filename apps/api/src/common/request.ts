import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

export type Role = 'owner' | 'staff';

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export interface AppRequest extends Request {
  user?: SessionUser;
  sessionTokenHash?: string;
}

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext) => {
  return ctx.switchToHttp().getRequest<AppRequest>().user;
});
