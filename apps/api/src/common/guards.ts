import { CanActivate, ExecutionContext, ForbiddenException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SessionsService } from '../auth/sessions.service';
import { AppConfig, CONFIG } from '../config';
import { IS_PUBLIC, OWNER_ONLY } from './decorators';
import type { AppRequest } from './request';

/**
 * Global guard. Every route needs a signed-in staff member unless it is marked
 * @Public(); routes marked @OwnerOnly() also need the owner role. Which bookings a
 * staff member may see is decided in the bookings service, next to the query.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionsService,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AppRequest>();
    const token: string | undefined = req.cookies?.[this.config.session.cookieName];
    if (token) {
      const found = await this.sessions.resolve(token);
      if (found) {
        req.user = found.user;
        req.sessionTokenHash = found.tokenHash;
      }
    }
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;
    if (!req.user) throw new UnauthorizedException('Please sign in');
    if (this.reflector.getAllAndOverride<boolean>(OWNER_ONLY, targets) && req.user.role !== 'owner') {
      throw new ForbiddenException('Only the owner can change this');
    }
    return true;
  }
}
