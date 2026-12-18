import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/** Same as the API: local runs read the repository's .env. */
export function loadLocalEnv() {
  const file = resolve(__dirname, '../../../../.env');
  if (process.env.NODE_ENV !== 'production' && existsSync(file)) process.loadEnvFile(file);
}
