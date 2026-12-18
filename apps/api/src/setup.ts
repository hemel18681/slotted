import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';
import { AppConfig } from './config';
import { securityMiddleware } from './common/security.middleware';
import { setRateLimits } from './common/throttle';

/** Builds the app for production and the scripts. Tests build it through Nest's testing module. */
export async function createApp(config: AppConfig, options: { logger?: false } = {}): Promise<INestApplication> {
  setRateLimits(config.rateLimit);
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config), {
    ...(options.logger === false ? { logger: false } : {}),
  });
  return configureApp(app, config);
}

/** Middleware and settings shared by every way of starting the app. */
export function configureApp(app: INestApplication, config: AppConfig): INestApplication {
  setRateLimits(config.rateLimit);
  const express = app as NestExpressApplication;
  express.setGlobalPrefix('api');
  express.set('trust proxy', config.trustProxy > 0 ? config.trustProxy : false);
  express.disable('x-powered-by');
  express.use(cookieParser());
  // The cron endpoint is called by a server with a Bearer token, not a browser, so it has no Origin.
  express.use(securityMiddleware(config.allowedOrigins, ['/api/jobs/run-due']));
  express.useBodyParser('json', { limit: '100kb' });
  express.enableShutdownHooks();
  return app;
}
