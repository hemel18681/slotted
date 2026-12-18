import { Inject, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { AppConfig, CONFIG } from '../config';
import { NotificationsService } from '../notifications/notifications.service';

/**
 * In-process timer for local runs and always-on hosts. Off by default in
 * production, where the cron endpoint does the job; both are safe together
 * because each email is claimed by exactly one runner.
 */
@Injectable()
export class SchedulerService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('Scheduler');
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    @Inject(CONFIG) private readonly config: AppConfig,
    private readonly notifications: NotificationsService,
  ) {}

  onApplicationBootstrap() {
    if (!this.config.runScheduler) return;
    this.timer = setInterval(() => void this.tick(), 60_000);
    this.timer.unref();
    this.logger.log('Sending due emails every minute');
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const r = await this.notifications.runDue({ limit: 100 });
      if (r.sent || r.failed || r.retrying) this.logger.log(`Emails: ${r.sent} sent, ${r.retrying} to retry, ${r.failed} failed`);
    } catch (err) {
      this.logger.error(err instanceof Error ? err.message : String(err));
    } finally {
      this.running = false;
    }
  }
}
