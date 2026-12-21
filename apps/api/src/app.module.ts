import { DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from './auth/auth.module';
import { BookingsModule } from './bookings/bookings.module';
import { CatalogModule } from './catalog/catalog.module';
import { Clock, CLOCK, systemClock } from './common/clock';
import { AuthGuard } from './common/guards';
import { defaultRateLimit } from './common/throttle';
import { AppConfig, CONFIG } from './config';
import { DbModule } from './db/db.module';
import { HealthController } from './health.controller';
import { JobsModule } from './jobs/jobs.module';
import { MailModule } from './mail/mail.module';
import { PublicModule } from './public/public.module';
import { SettingsModule } from './settings/settings.module';
import { TeamModule } from './team/team.module';

@Module({})
export class AppModule {
  static forRoot(config: AppConfig, clock: Clock = systemClock): DynamicModule {
    return {
      module: AppModule,
      global: true,
      imports: [
        // Per-IP limits kept in memory: fine for one instance, which is what a small business runs.
        ThrottlerModule.forRoot({
          throttlers: [{ name: 'default', ttl: 60_000, limit: defaultRateLimit }],
          errorMessage: 'Too many tries. Wait a minute and try again.',
        }),
        DbModule,
        MailModule,
        AuthModule,
        SettingsModule,
        CatalogModule,
        TeamModule,
        BookingsModule,
        PublicModule,
        JobsModule,
      ],
      controllers: [HealthController],
      providers: [
        { provide: CONFIG, useValue: config },
        { provide: CLOCK, useValue: clock },
        // Order matters: rate limit first, then who you are.
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useClass: AuthGuard },
      ],
      exports: [CONFIG, CLOCK],
    };
  }
}
