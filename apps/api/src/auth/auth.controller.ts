import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { z } from 'zod';
import { AppConfig, CONFIG } from '../config';
import { Public } from '../common/decorators';
import { CurrentUser } from '../common/request';
import type { AppRequest, SessionUser } from '../common/request';
import { strictRateLimit } from '../common/throttle';
import { emailSchema, parse, passwordSchema } from '../common/validation';
import { AuthService } from './auth.service';
import { SessionsService } from './sessions.service';

const Strict = () => Throttle({ default: { limit: strictRateLimit, ttl: 60_000 } });

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionsService,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {}

  @Public()
  @Strict()
  @HttpCode(200)
  @Post('sign-in')
  async signIn(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const { email, password } = parse(z.object({ email: emailSchema, password: z.string().min(1).max(200) }), body);
    const { user, token } = await this.auth.signIn(email, password);
    res.cookie(this.config.session.cookieName, token, this.sessions.cookieOptions());
    return { user };
  }

  @Public()
  @HttpCode(204)
  @Post('sign-out')
  async signOut(@Req() req: AppRequest, @Res({ passthrough: true }) res: Response) {
    if (req.sessionTokenHash) await this.sessions.revoke(req.sessionTokenHash);
    res.clearCookie(this.config.session.cookieName, { path: '/' });
  }

  @Get('me')
  me(@CurrentUser() user: SessionUser) {
    return { user };
  }

  /** Who is signed in, or null: lets the dashboard send signed-out visitors to sign in without a 401 in the console. */
  @Public()
  @Get('session')
  session(@Req() req: AppRequest) {
    return { user: req.user ?? null };
  }

  @Public()
  @Strict()
  @HttpCode(204)
  @Post('forgot-password')
  async forgot(@Body() body: unknown) {
    const { email } = parse(z.object({ email: emailSchema }), body);
    await this.auth.requestPasswordLink(email);
  }

  @Public()
  @Strict()
  @HttpCode(200)
  @Post('check-link')
  checkLink(@Body() body: unknown) {
    const { token } = parse(z.object({ token: z.string().max(100) }), body);
    return this.auth.checkPasswordToken(token);
  }

  @Public()
  @Strict()
  @HttpCode(200)
  @Post('set-password')
  async setPassword(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const input = parse(z.object({ token: z.string().max(100), password: passwordSchema }), body);
    const { user, token } = await this.auth.setPassword(input.token, input.password);
    res.cookie(this.config.session.cookieName, token, this.sessions.cookieOptions());
    return { user };
  }
}
