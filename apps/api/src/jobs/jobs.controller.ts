import { Controller, HttpCode, Inject, NotFoundException, Post, Req, UnauthorizedException } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { AppConfig, CONFIG } from '../config';
import { Public } from '../common/decorators';
import { NotificationsService } from '../notifications/notifications.service';

/**
 * Sends whatever emails are due. Free hosts put the API to sleep, so a timer
 * inside it can't be trusted to fire: a scheduled GitHub Action (or any cron
 * service) calls this every 10 minutes with the JOB_SECRET as a Bearer token.
 */
@SkipThrottle()
@Controller('jobs')
export class JobsController {
  constructor(
    @Inject(CONFIG) private readonly config: AppConfig,
    private readonly notifications: NotificationsService,
  ) {}

  @Public()
  @HttpCode(200)
  @Post('run-due')
  async runDue(@Req() req: Request) {
    if (!this.config.jobSecret) throw new NotFoundException();
    const given = Buffer.from((req.headers.authorization ?? '').replace(/^Bearer\s+/i, ''));
    const expected = Buffer.from(this.config.jobSecret);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new UnauthorizedException();
    return this.notifications.runDue({ limit: 200 });
  }
}
