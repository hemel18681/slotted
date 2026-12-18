import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { Logger } from '@nestjs/common';
import { loadConfig } from './config';
import { createApp } from './setup';

/** Local runs read the repository's .env; containers and hosts pass real environment variables. */
function loadLocalEnv() {
  const file = resolve(__dirname, '../../../.env');
  if (process.env.NODE_ENV !== 'production' && existsSync(file)) process.loadEnvFile(file);
}

async function bootstrap() {
  loadLocalEnv();
  const config = loadConfig();
  const app = await createApp(config);
  await app.listen(config.port);
  Logger.log(
    `API on http://localhost:${config.port}/api (mail: ${config.mail.transport}, reminder timer: ${config.runScheduler ? 'on' : 'off'})`,
    'Slotted',
  );
}

bootstrap().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
